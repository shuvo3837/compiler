#ifndef AST_H
#define AST_H

#include "../common/types.h"
#include <stdbool.h>

typedef enum {
    NODE_PROGRAM,
    NODE_BLOCK,
    NODE_DECL,
    NODE_ASSIGN,
    NODE_IF,
    NODE_WHILE,
    NODE_PRINT,
    NODE_BINARY_OP,
    NODE_UNARY_OP,
    NODE_INT_LITERAL,
    NODE_FLOAT_LITERAL,
    NODE_BOOL_LITERAL,
    NODE_IDENTIFIER
} ASTNodeType;

typedef struct ASTNode {
    ASTNodeType node_type;
    DataType data_type;      // Inferred/annotated during semantic analysis
    int line;
    struct ASTNode* next;    // Linked list pointer for statements in a block

    union {
        // NODE_PROGRAM or NODE_BLOCK
        struct {
            struct ASTNode* statements;
        } block;

        // NODE_DECL: e.g., int x; or int x = 5;
        struct {
            DataType var_type;
            char* name;
            struct ASTNode* init_expr; // Optional initializer (NULL if uninitialized)
        } decl;

        // NODE_ASSIGN: e.g., x = a + b;
        struct {
            char* name;
            struct ASTNode* expr;
        } assign;

        // NODE_IF: if (cond) then_branch else else_branch
        struct {
            struct ASTNode* condition;
            struct ASTNode* then_branch;
            struct ASTNode* else_branch; // NULL if no else
        } if_stmt;

        // NODE_WHILE: while (cond) body
        struct {
            struct ASTNode* condition;
            struct ASTNode* body;
        } while_stmt;

        // NODE_PRINT: print(expr);
        struct {
            struct ASTNode* expr;
        } print_stmt;

        // NODE_BINARY_OP: left op right
        struct {
            OperatorType op;
            struct ASTNode* left;
            struct ASTNode* right;
        } binary;

        // NODE_UNARY_OP: op operand (! or unary -)
        struct {
            OperatorType op;
            struct ASTNode* operand;
        } unary;

        // NODE_INT_LITERAL
        int int_val;

        // NODE_FLOAT_LITERAL
        double float_val;

        // NODE_BOOL_LITERAL
        bool bool_val;

        // NODE_IDENTIFIER
        char* id_name;
    } data;
} ASTNode;

// Statement list helper
ASTNode* ast_append_stmt(ASTNode* list, ASTNode* stmt);

// Node constructors
ASTNode* ast_create_program(ASTNode* statements, int line);
ASTNode* ast_create_block(ASTNode* statements, int line);
ASTNode* ast_create_decl(DataType var_type, const char* name, ASTNode* init_expr, int line);
ASTNode* ast_create_assign(const char* name, ASTNode* expr, int line);
ASTNode* ast_create_if(ASTNode* condition, ASTNode* then_branch, ASTNode* else_branch, int line);
ASTNode* ast_create_while(ASTNode* condition, ASTNode* body, int line);
ASTNode* ast_create_print(ASTNode* expr, int line);
ASTNode* ast_create_binary(OperatorType op, ASTNode* left, ASTNode* right, int line);
ASTNode* ast_create_unary(OperatorType op, ASTNode* operand, int line);
ASTNode* ast_create_int(int val, int line);
ASTNode* ast_create_float(double val, int line);
ASTNode* ast_create_bool(bool val, int line);
ASTNode* ast_create_identifier(const char* name, int line);

// Tree printing & cleanup
void ast_print(const ASTNode* node, int indent);
void ast_print_json_string(const ASTNode* node);
void ast_free(ASTNode* node);

#endif // AST_H