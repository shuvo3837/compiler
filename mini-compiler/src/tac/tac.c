#include "tac.h"
#include "../common/types.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_TAC_INSTRUCTIONS 2048
#define MAX_INSTR_LEN 256

static char* tac_instructions[MAX_TAC_INSTRUCTIONS];
static int tac_count = 0;
static int temp_counter = 0;
static int label_counter = 0;

static char* str_dup(const char* s) {
    if (!s) return NULL;
    size_t len = strlen(s) + 1;
    char* copy = (char*)malloc(len);
    if (copy) {
        memcpy(copy, s, len);
    }
    return copy;
}

static void emit_tac(const char* text) {
    if (tac_count >= MAX_TAC_INSTRUCTIONS) return;
    tac_instructions[tac_count++] = str_dup(text);
}

static char* new_temp(void) {
    char buf[32];
    snprintf(buf, sizeof(buf), "t%d", ++temp_counter);
    return str_dup(buf);
}

static char* new_label(void) {
    char buf[32];
    snprintf(buf, sizeof(buf), "L%d", ++label_counter);
    return str_dup(buf);
}

void tac_init(void) {
    tac_free();
    tac_count = 0;
    temp_counter = 0;
    label_counter = 0;
}

static char* gen_expr(const ASTNode* node);
static void gen_stmt(const ASTNode* node);

static char* gen_expr(const ASTNode* node) {
    if (!node) return str_dup("0");

    char buf[MAX_INSTR_LEN];

    switch (node->node_type) {
        case NODE_INT_LITERAL: {
            snprintf(buf, sizeof(buf), "%d", node->data.int_val);
            return str_dup(buf);
        }

        case NODE_FLOAT_LITERAL: {
            snprintf(buf, sizeof(buf), "%g", node->data.float_val);
            return str_dup(buf);
        }

        case NODE_BOOL_LITERAL: {
            return str_dup(node->data.bool_val ? "true" : "false");
        }

        case NODE_IDENTIFIER: {
            return str_dup(node->data.id_name);
        }

        case NODE_UNARY_OP: {
            char* operand = gen_expr(node->data.unary.operand);
            char* temp = new_temp();
            snprintf(buf, sizeof(buf), "%s = %s %s",
                     temp, operator_to_string(node->data.unary.op), operand);
            emit_tac(buf);
            free(operand);
            return temp;
        }

        case NODE_BINARY_OP: {
            char* left = gen_expr(node->data.binary.left);
            char* right = gen_expr(node->data.binary.right);
            char* temp = new_temp();
            snprintf(buf, sizeof(buf), "%s = %s %s %s",
                     temp, left, operator_to_string(node->data.binary.op), right);
            emit_tac(buf);
            free(left);
            free(right);
            return temp;
        }

        default:
            return str_dup("0");
    }
}

static void gen_stmt_list(const ASTNode* head) {
    for (const ASTNode* curr = head; curr; curr = curr->next) {
        gen_stmt(curr);
    }
}

static void gen_stmt(const ASTNode* node) {
    if (!node) return;

    char buf[MAX_INSTR_LEN];

    switch (node->node_type) {
        case NODE_PROGRAM:
        case NODE_BLOCK:
            gen_stmt_list(node->data.block.statements);
            break;

        case NODE_DECL: {
            if (node->data.decl.init_expr) {
                char* rhs = gen_expr(node->data.decl.init_expr);
                snprintf(buf, sizeof(buf), "%s = %s", node->data.decl.name, rhs);
                emit_tac(buf);
                free(rhs);
            }
            break;
        }

        case NODE_ASSIGN: {
            char* rhs = gen_expr(node->data.assign.expr);
            snprintf(buf, sizeof(buf), "%s = %s", node->data.assign.name, rhs);
            emit_tac(buf);
            free(rhs);
            break;
        }

        case NODE_IF: {
            char* cond = gen_expr(node->data.if_stmt.condition);
            if (node->data.if_stmt.else_branch) {
                char* l_else = new_label();
                char* l_end = new_label();

                snprintf(buf, sizeof(buf), "ifFalse %s goto %s", cond, l_else);
                emit_tac(buf);

                gen_stmt(node->data.if_stmt.then_branch);

                snprintf(buf, sizeof(buf), "goto %s", l_end);
                emit_tac(buf);

                snprintf(buf, sizeof(buf), "%s:", l_else);
                emit_tac(buf);

                gen_stmt(node->data.if_stmt.else_branch);

                snprintf(buf, sizeof(buf), "%s:", l_end);
                emit_tac(buf);

                free(l_else);
                free(l_end);
            } else {
                char* l_end = new_label();

                snprintf(buf, sizeof(buf), "ifFalse %s goto %s", cond, l_end);
                emit_tac(buf);

                gen_stmt(node->data.if_stmt.then_branch);

                snprintf(buf, sizeof(buf), "%s:", l_end);
                emit_tac(buf);

                free(l_end);
            }
            free(cond);
            break;
        }

        case NODE_WHILE: {
            char* l_start = new_label();
            char* l_end = new_label();

            snprintf(buf, sizeof(buf), "%s:", l_start);
            emit_tac(buf);

            char* cond = gen_expr(node->data.while_stmt.condition);
            snprintf(buf, sizeof(buf), "ifFalse %s goto %s", cond, l_end);
            emit_tac(buf);

            gen_stmt(node->data.while_stmt.body);

            snprintf(buf, sizeof(buf), "goto %s", l_start);
            emit_tac(buf);

            snprintf(buf, sizeof(buf), "%s:", l_end);
            emit_tac(buf);

            free(cond);
            free(l_start);
            free(l_end);
            break;
        }

        case NODE_PRINT: {
            char* val = gen_expr(node->data.print_stmt.expr);
            snprintf(buf, sizeof(buf), "print %s", val);
            emit_tac(buf);
            free(val);
            break;
        }

        default:
            break;
    }
}

void tac_generate(const ASTNode* root) {
    tac_init();
    if (root) {
        gen_stmt(root);
    }
}

void tac_print(void) {
    printf("=== Three-Address Code (TAC) ===\n");
    for (int i = 0; i < tac_count; i++) {
        printf("%s\n", tac_instructions[i]);
    }
}

static void print_json_escaped(const char* str) {
    for (const char* p = str; *p; p++) {
        switch (*p) {
            case '"':  printf("\\\""); break;
            case '\\': printf("\\\\"); break;
            case '\n': printf("\\n"); break;
            default:   putchar(*p); break;
        }
    }
}

void tac_print_json(void) {
    printf("[\n");
    for (int i = 0; i < tac_count; i++) {
        printf("    \"");
        print_json_escaped(tac_instructions[i]);
        printf("\"%s\n", (i + 1 < tac_count) ? "," : "");
    }
    printf("  ]");
}

void tac_free(void) {
    for (int i = 0; i < tac_count; i++) {
        free(tac_instructions[i]);
        tac_instructions[i] = NULL;
    }
    tac_count = 0;
}