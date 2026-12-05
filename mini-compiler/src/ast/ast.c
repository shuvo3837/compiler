#include "ast.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char* str_dup(const char* s) {
    if (!s) return NULL;
    size_t len = strlen(s) + 1;
    char* copy = (char*)malloc(len);
    if (copy) {
        memcpy(copy, s, len);
    }
    return copy;
}

static ASTNode* alloc_node(ASTNodeType type, int line) {
    ASTNode* node = (ASTNode*)calloc(1, sizeof(ASTNode));
    if (!node) {
        fprintf(stderr, "Fatal: Out of memory allocating ASTNode\n");
        exit(1);
    }
    node->node_type = type;
    node->data_type = TYPE_UNKNOWN;
    node->line = line;
    node->next = NULL;
    return node;
}

ASTNode* ast_append_stmt(ASTNode* list, ASTNode* stmt) {
    if (!list) return stmt;
    if (!stmt) return list;
    ASTNode* curr = list;
    while (curr->next) {
        curr = curr->next;
    }
    curr->next = stmt;
    return list;
}

ASTNode* ast_create_program(ASTNode* statements, int line) {
    ASTNode* node = alloc_node(NODE_PROGRAM, line);
    node->data.block.statements = statements;
    return node;
}

ASTNode* ast_create_block(ASTNode* statements, int line) {
    ASTNode* node = alloc_node(NODE_BLOCK, line);
    node->data.block.statements = statements;
    return node;
}

ASTNode* ast_create_decl(DataType var_type, const char* name, ASTNode* init_expr, int line) {
    ASTNode* node = alloc_node(NODE_DECL, line);
    node->data_type = var_type;
    node->data.decl.var_type = var_type;
    node->data.decl.name = str_dup(name);
    node->data.decl.init_expr = init_expr;
    return node;
}

ASTNode* ast_create_assign(const char* name, ASTNode* expr, int line) {
    ASTNode* node = alloc_node(NODE_ASSIGN, line);
    node->data.assign.name = str_dup(name);
    node->data.assign.expr = expr;
    return node;
}

ASTNode* ast_create_if(ASTNode* condition, ASTNode* then_branch, ASTNode* else_branch, int line) {
    ASTNode* node = alloc_node(NODE_IF, line);
    node->data.if_stmt.condition = condition;
    node->data.if_stmt.then_branch = then_branch;
    node->data.if_stmt.else_branch = else_branch;
    return node;
}

ASTNode* ast_create_while(ASTNode* condition, ASTNode* body, int line) {
    ASTNode* node = alloc_node(NODE_WHILE, line);
    node->data.while_stmt.condition = condition;
    node->data.while_stmt.body = body;
    return node;
}

ASTNode* ast_create_print(ASTNode* expr, int line) {
    ASTNode* node = alloc_node(NODE_PRINT, line);
    node->data.print_stmt.expr = expr;
    return node;
}

ASTNode* ast_create_binary(OperatorType op, ASTNode* left, ASTNode* right, int line) {
    ASTNode* node = alloc_node(NODE_BINARY_OP, line);
    node->data.binary.op = op;
    node->data.binary.left = left;
    node->data.binary.right = right;
    return node;
}

ASTNode* ast_create_unary(OperatorType op, ASTNode* operand, int line) {
    ASTNode* node = alloc_node(NODE_UNARY_OP, line);
    node->data.unary.op = op;
    node->data.unary.operand = operand;
    return node;
}

ASTNode* ast_create_int(int val, int line) {
    ASTNode* node = alloc_node(NODE_INT_LITERAL, line);
    node->data_type = TYPE_INT;
    node->data.int_val = val;
    return node;
}

ASTNode* ast_create_float(double val, int line) {
    ASTNode* node = alloc_node(NODE_FLOAT_LITERAL, line);
    node->data_type = TYPE_FLOAT;
    node->data.float_val = val;
    return node;
}

ASTNode* ast_create_bool(bool val, int line) {
    ASTNode* node = alloc_node(NODE_BOOL_LITERAL, line);
    node->data_type = TYPE_BOOL;
    node->data.bool_val = val;
    return node;
}

ASTNode* ast_create_identifier(const char* name, int line) {
    ASTNode* node = alloc_node(NODE_IDENTIFIER, line);
    node->data.id_name = str_dup(name);
    return node;
}

static void print_indent_spaces(FILE* out, int indent) {
    for (int i = 0; i < indent; i++) {
        fprintf(out, "  ");
    }
}

static void ast_print_to_stream(FILE* out, const ASTNode* node, int indent) {
    if (!node) return;

    print_indent_spaces(out, indent);

    switch (node->node_type) {
        case NODE_PROGRAM:
            fprintf(out, "Program (line %d)\n", node->line);
            for (const ASTNode* s = node->data.block.statements; s; s = s->next) {
                ast_print_to_stream(out, s, indent + 1);
            }
            break;

        case NODE_BLOCK:
            fprintf(out, "Block (line %d)\n", node->line);
            for (const ASTNode* s = node->data.block.statements; s; s = s->next) {
                ast_print_to_stream(out, s, indent + 1);
            }
            break;

        case NODE_DECL:
            fprintf(out, "Declaration: %s %s (line %d)\n",
                    data_type_to_string(node->data.decl.var_type),
                    node->data.decl.name,
                    node->line);
            if (node->data.decl.init_expr) {
                print_indent_spaces(out, indent + 1);
                fprintf(out, "Initializer:\n");
                ast_print_to_stream(out, node->data.decl.init_expr, indent + 2);
            }
            break;

        case NODE_ASSIGN:
            fprintf(out, "Assignment: %s (line %d)\n", node->data.assign.name, node->line);
            ast_print_to_stream(out, node->data.assign.expr, indent + 1);
            break;

        case NODE_IF:
            fprintf(out, "IfStatement (line %d)\n", node->line);
            print_indent_spaces(out, indent + 1);
            fprintf(out, "Condition:\n");
            ast_print_to_stream(out, node->data.if_stmt.condition, indent + 2);
            print_indent_spaces(out, indent + 1);
            fprintf(out, "Then:\n");
            ast_print_to_stream(out, node->data.if_stmt.then_branch, indent + 2);
            if (node->data.if_stmt.else_branch) {
                print_indent_spaces(out, indent + 1);
                fprintf(out, "Else:\n");
                ast_print_to_stream(out, node->data.if_stmt.else_branch, indent + 2);
            }
            break;

        case NODE_WHILE:
            fprintf(out, "WhileStatement (line %d)\n", node->line);
            print_indent_spaces(out, indent + 1);
            fprintf(out, "Condition:\n");
            ast_print_to_stream(out, node->data.while_stmt.condition, indent + 2);
            print_indent_spaces(out, indent + 1);
            fprintf(out, "Body:\n");
            ast_print_to_stream(out, node->data.while_stmt.body, indent + 2);
            break;

        case NODE_PRINT:
            fprintf(out, "PrintStatement (line %d)\n", node->line);
            ast_print_to_stream(out, node->data.print_stmt.expr, indent + 1);
            break;

        case NODE_BINARY_OP:
            fprintf(out, "BinaryOp '%s' [type: %s] (line %d)\n",
                    operator_to_string(node->data.binary.op),
                    data_type_to_string(node->data_type),
                    node->line);
            ast_print_to_stream(out, node->data.binary.left, indent + 1);
            ast_print_to_stream(out, node->data.binary.right, indent + 1);
            break;

        case NODE_UNARY_OP:
            fprintf(out, "UnaryOp '%s' [type: %s] (line %d)\n",
                    operator_to_string(node->data.unary.op),
                    data_type_to_string(node->data_type),
                    node->line);
            ast_print_to_stream(out, node->data.unary.operand, indent + 1);
            break;

        case NODE_INT_LITERAL:
            fprintf(out, "IntLiteral: %d (line %d)\n", node->data.int_val, node->line);
            break;

        case NODE_FLOAT_LITERAL:
            fprintf(out, "FloatLiteral: %g (line %d)\n", node->data.float_val, node->line);
            break;

        case NODE_BOOL_LITERAL:
            fprintf(out, "BoolLiteral: %s (line %d)\n", node->data.bool_val ? "true" : "false", node->line);
            break;

        case NODE_IDENTIFIER:
            fprintf(out, "Identifier: %s [type: %s] (line %d)\n",
                    node->data.id_name,
                    data_type_to_string(node->data_type),
                    node->line);
            break;
    }
}

void ast_print(const ASTNode* node, int indent) {
    ast_print_to_stream(stdout, node, indent);
}

void ast_print_json_string(const ASTNode* node) {
    if (!node) {
        printf("\"\"");
        return;
    }
    FILE* tmp = tmpfile();
    if (!tmp) {
        printf("\"\"");
        return;
    }
    ast_print_to_stream(tmp, node, 0);
    rewind(tmp);

    putchar('"');
    int ch;
    while ((ch = fgetc(tmp)) != EOF) {
        switch (ch) {
            case '"':  printf("\\\""); break;
            case '\\': printf("\\\\"); break;
            case '\n': printf("\\n"); break;
            case '\r': break;
            case '\t': printf("\\t"); break;
            default:   putchar(ch); break;
        }
    }
    putchar('"');
    fclose(tmp);
}

void ast_free(ASTNode* node) {
    if (!node) return;

    ast_free(node->next);

    switch (node->node_type) {
        case NODE_PROGRAM:
        case NODE_BLOCK:
            ast_free(node->data.block.statements);
            break;
        case NODE_DECL:
            free(node->data.decl.name);
            ast_free(node->data.decl.init_expr);
            break;
        case NODE_ASSIGN:
            free(node->data.assign.name);
            ast_free(node->data.assign.expr);
            break;
        case NODE_IF:
            ast_free(node->data.if_stmt.condition);
            ast_free(node->data.if_stmt.then_branch);
            ast_free(node->data.if_stmt.else_branch);
            break;
        case NODE_WHILE:
            ast_free(node->data.while_stmt.condition);
            ast_free(node->data.while_stmt.body);
            break;
        case NODE_PRINT:
            ast_free(node->data.print_stmt.expr);
            break;
        case NODE_BINARY_OP:
            ast_free(node->data.binary.left);
            ast_free(node->data.binary.right);
            break;
        case NODE_UNARY_OP:
            ast_free(node->data.unary.operand);
            break;
        case NODE_IDENTIFIER:
            free(node->data.id_name);
            break;
        case NODE_INT_LITERAL:
        case NODE_FLOAT_LITERAL:
        case NODE_BOOL_LITERAL:
            break;
    }

    free(node);
}