#include "semantic.h"
#include "../symbol_table/symbol_table.h"
#include "../common/error.h"
#include <stdio.h>

static void analyze_stmt(ASTNode* node);
static DataType analyze_expr(ASTNode* node);

static bool is_numeric(DataType t) {
    return (t == TYPE_INT || t == TYPE_FLOAT);
}

static bool is_assignable(DataType target, DataType value) {
    if (target == TYPE_ERROR || value == TYPE_ERROR) return true; // Suppress cascading errors
    if (target == value) return true;
    // Allow widening int -> float
    if (target == TYPE_FLOAT && value == TYPE_INT) return true;
    return false;
}

static DataType analyze_expr(ASTNode* node) {
    if (!node) return TYPE_ERROR;

    switch (node->node_type) {
        case NODE_INT_LITERAL:
            node->data_type = TYPE_INT;
            return TYPE_INT;

        case NODE_FLOAT_LITERAL:
            node->data_type = TYPE_FLOAT;
            return TYPE_FLOAT;

        case NODE_BOOL_LITERAL:
            node->data_type = TYPE_BOOL;
            return TYPE_BOOL;

        case NODE_IDENTIFIER: {
            Symbol* sym = symtab_lookup(node->data.id_name);
            if (!sym) {
                report_error(ERR_SEMANTIC, node->line,
                             "Undeclared identifier '%s'", node->data.id_name);
                node->data_type = TYPE_ERROR;
                return TYPE_ERROR;
            }
            node->data_type = sym->type;
            return sym->type;
        }

        case NODE_UNARY_OP: {
            DataType operand_type = analyze_expr(node->data.unary.operand);
            if (operand_type == TYPE_ERROR) {
                node->data_type = TYPE_ERROR;
                return TYPE_ERROR;
            }

            if (node->data.unary.op == OP_NOT) {
                if (operand_type != TYPE_BOOL) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Logical '!' requires a 'bool' operand, got '%s'",
                                 data_type_to_string(operand_type));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }
                node->data_type = TYPE_BOOL;
                return TYPE_BOOL;
            }

            if (node->data.unary.op == OP_NEG) {
                if (!is_numeric(operand_type)) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Unary '-' requires numeric operand ('int' or 'float'), got '%s'",
                                 data_type_to_string(operand_type));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }
                node->data_type = operand_type;
                return operand_type;
            }

            node->data_type = TYPE_ERROR;
            return TYPE_ERROR;
        }

        case NODE_BINARY_OP: {
            DataType left_t = analyze_expr(node->data.binary.left);
            DataType right_t = analyze_expr(node->data.binary.right);

            if (left_t == TYPE_ERROR || right_t == TYPE_ERROR) {
                node->data_type = TYPE_ERROR;
                return TYPE_ERROR;
            }

            OperatorType op = node->data.binary.op;

            // Arithmetic operators: +, -, *, /, %
            if (op == OP_ADD || op == OP_SUB || op == OP_MUL || op == OP_DIV || op == OP_MOD) {
                if (op == OP_MOD) {
                    if (left_t != TYPE_INT || right_t != TYPE_INT) {
                        report_error(ERR_SEMANTIC, node->line,
                                     "Operator '%%' requires 'int' operands, got '%s' and '%s'",
                                     data_type_to_string(left_t), data_type_to_string(right_t));
                        node->data_type = TYPE_ERROR;
                        return TYPE_ERROR;
                    }
                    node->data_type = TYPE_INT;
                    return TYPE_INT;
                }

                if (!is_numeric(left_t) || !is_numeric(right_t)) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Arithmetic operator '%s' requires numeric operands, got '%s' and '%s'",
                                 operator_to_string(op),
                                 data_type_to_string(left_t), data_type_to_string(right_t));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }

                DataType res = (left_t == TYPE_FLOAT || right_t == TYPE_FLOAT) ? TYPE_FLOAT : TYPE_INT;
                node->data_type = res;
                return res;
            }

            // Ordering relational operators: <, >, <=, >=
            if (op == OP_LT || op == OP_GT || op == OP_LE || op == OP_GE) {
                if (!is_numeric(left_t) || !is_numeric(right_t)) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Relational operator '%s' requires numeric operands, got '%s' and '%s'",
                                 operator_to_string(op),
                                 data_type_to_string(left_t), data_type_to_string(right_t));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }
                node->data_type = TYPE_BOOL;
                return TYPE_BOOL;
            }

            // Equality operators: ==, !=
            if (op == OP_EQ || op == OP_NE) {
                bool compatible = (left_t == right_t) || (is_numeric(left_t) && is_numeric(right_t));
                if (!compatible) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Cannot compare incompatible types '%s' and '%s' with '%s'",
                                 data_type_to_string(left_t), data_type_to_string(right_t),
                                 operator_to_string(op));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }
                node->data_type = TYPE_BOOL;
                return TYPE_BOOL;
            }

            // Logical operators: &&, ||
            if (op == OP_AND || op == OP_OR) {
                if (left_t != TYPE_BOOL || right_t != TYPE_BOOL) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Logical operator '%s' requires 'bool' operands, got '%s' and '%s'",
                                 operator_to_string(op),
                                 data_type_to_string(left_t), data_type_to_string(right_t));
                    node->data_type = TYPE_ERROR;
                    return TYPE_ERROR;
                }
                node->data_type = TYPE_BOOL;
                return TYPE_BOOL;
            }

            node->data_type = TYPE_ERROR;
            return TYPE_ERROR;
        }

        default:
            node->data_type = TYPE_ERROR;
            return TYPE_ERROR;
    }
}

static void analyze_stmt_list(ASTNode* head) {
    for (ASTNode* curr = head; curr; curr = curr->next) {
        analyze_stmt(curr);
    }
}

static void analyze_stmt(ASTNode* node) {
    if (!node) return;

    switch (node->node_type) {
        case NODE_PROGRAM:
            analyze_stmt_list(node->data.block.statements);
            break;

        case NODE_BLOCK:
            symtab_enter_scope();
            analyze_stmt_list(node->data.block.statements);
            symtab_exit_scope();
            break;

        case NODE_DECL: {
            DataType init_type = TYPE_UNKNOWN;
            bool has_init = (node->data.decl.init_expr != NULL);

            if (has_init) {
                init_type = analyze_expr(node->data.decl.init_expr);
                if (!is_assignable(node->data.decl.var_type, init_type)) {
                    report_error(ERR_SEMANTIC, node->line,
                                 "Type mismatch in initialization of '%s': cannot assign '%s' to '%s'",
                                 node->data.decl.name,
                                 data_type_to_string(init_type),
                                 data_type_to_string(node->data.decl.var_type));
                }
            }

            if (!symtab_insert(node->data.decl.name, node->data.decl.var_type, node->line, has_init)) {
                report_error(ERR_SEMANTIC, node->line,
                             "Redeclaration of variable '%s' in the same scope (scope level %d)",
                             node->data.decl.name, symtab_current_scope());
            }
            break;
        }

        case NODE_ASSIGN: {
            Symbol* sym = symtab_lookup(node->data.assign.name);
            DataType expr_type = analyze_expr(node->data.assign.expr);

            if (!sym) {
                report_error(ERR_SEMANTIC, node->line,
                             "Assignment to undeclared variable '%s'",
                             node->data.assign.name);
                break;
            }

            if (!is_assignable(sym->type, expr_type)) {
                report_error(ERR_SEMANTIC, node->line,
                             "Type mismatch in assignment to '%s': cannot assign '%s' to '%s'",
                             node->data.assign.name,
                             data_type_to_string(expr_type),
                             data_type_to_string(sym->type));
            } else {
                symtab_mark_initialized(node->data.assign.name);
            }
            break;
        }

        case NODE_IF: {
            DataType cond_type = analyze_expr(node->data.if_stmt.condition);
            if (cond_type != TYPE_ERROR && cond_type != TYPE_BOOL) {
                report_error(ERR_SEMANTIC, node->line,
                             "Condition in 'if' statement must be 'bool', got '%s'",
                             data_type_to_string(cond_type));
            }
            analyze_stmt(node->data.if_stmt.then_branch);
            if (node->data.if_stmt.else_branch) {
                analyze_stmt(node->data.if_stmt.else_branch);
            }
            break;
        }

        case NODE_WHILE: {
            DataType cond_type = analyze_expr(node->data.while_stmt.condition);
            if (cond_type != TYPE_ERROR && cond_type != TYPE_BOOL) {
                report_error(ERR_SEMANTIC, node->line,
                             "Condition in 'while' statement must be 'bool', got '%s'",
                             data_type_to_string(cond_type));
            }
            analyze_stmt(node->data.while_stmt.body);
            break;
        }

        case NODE_PRINT: {
            DataType expr_type = analyze_expr(node->data.print_stmt.expr);
            if (expr_type == TYPE_VOID) {
                report_error(ERR_SEMANTIC, node->line, "Invalid expression in 'print' statement");
            }
            break;
        }

        default:
            break;
    }
}

bool semantic_analyze(ASTNode* root) {
    symtab_init();
    if (root) {
        analyze_stmt(root);
    }
    return !has_phase_errors(ERR_SEMANTIC);
}