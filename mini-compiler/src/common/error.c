#include "error.h"
#include "types.h"
#include <stdio.h>
#include <stdarg.h>
#include <string.h>

#define MAX_ERRORS 256

static CompilerError error_list[MAX_ERRORS];
static int error_count = 0;

const char* data_type_to_string(DataType type) {
    switch (type) {
        case TYPE_INT:     return "int";
        case TYPE_FLOAT:   return "float";
        case TYPE_BOOL:    return "bool";
        case TYPE_VOID:    return "void";
        case TYPE_ERROR:   return "error";
        default:           return "unknown";
    }
}

const char* operator_to_string(OperatorType op) {
    switch (op) {
        case OP_ADD: return "+";
        case OP_SUB: return "-";
        case OP_MUL: return "*";
        case OP_DIV: return "/";
        case OP_MOD: return "%";
        case OP_LT:  return "<";
        case OP_GT:  return ">";
        case OP_LE:  return "<=";
        case OP_GE:  return ">=";
        case OP_EQ:  return "==";
        case OP_NE:  return "!=";
        case OP_AND: return "&&";
        case OP_OR:  return "||";
        case OP_NOT: return "!";
        case OP_NEG: return "-";
        default:     return "?";
    }
}

void error_init(void) {
    error_count = 0;
}

void report_error(ErrorPhase phase, int line, const char* format, ...) {
    if (error_count >= MAX_ERRORS) return;

    error_list[error_count].phase = phase;
    error_list[error_count].line = line;

    va_list args;
    va_start(args, format);
    vsnprintf(error_list[error_count].message, sizeof(error_list[error_count].message), format, args);
    va_end(args);

    error_count++;
}

bool has_errors(void) {
    return error_count > 0;
}

bool has_phase_errors(ErrorPhase phase) {
    for (int i = 0; i < error_count; i++) {
        if (error_list[i].phase == phase) {
            return true;
        }
    }
    return false;
}

int get_error_count(void) {
    return error_count;
}

const CompilerError* get_error_at(int index) {
    if (index < 0 || index >= error_count) return NULL;
    return &error_list[index];
}

static const char* phase_to_string(ErrorPhase phase) {
    switch (phase) {
        case ERR_LEXICAL:  return "Lexical Error";
        case ERR_SYNTAX:   return "Syntax Error";
        case ERR_SEMANTIC: return "Semantic Error";
        default:           return "Error";
    }
}

void print_all_errors(void) {
    for (int i = 0; i < error_count; i++) {
        fprintf(stderr, "[%s] Line %d: %s\n",
                phase_to_string(error_list[i].phase),
                error_list[i].line,
                error_list[i].message);
    }
}

static void print_json_escaped(const char* str) {
    for (const char* p = str; *p; p++) {
        switch (*p) {
            case '"':  printf("\\\""); break;
            case '\\': printf("\\\\"); break;
            case '\n': printf("\\n"); break;
            case '\r': printf("\\r"); break;
            case '\t': printf("\\t"); break;
            default:   putchar(*p); break;
        }
    }
}

void print_errors_json(void) {
    printf("[\n");
    for (int i = 0; i < error_count; i++) {
        printf("    {\"phase\": \"%s\", \"line\": %d, \"message\": \"",
               phase_to_string(error_list[i].phase),
               error_list[i].line);
        print_json_escaped(error_list[i].message);
        printf("\"}%s\n", (i + 1 < error_count) ? "," : "");
    }
    printf("  ]");
}