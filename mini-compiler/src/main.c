#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>

#include "ast/ast.h"
#include "symbol_table/symbol_table.h"
#include "semantic/semantic.h"
#include "tac/tac.h"
#include "common/error.h"

extern FILE* yyin;
extern int yyparse(void);
extern ASTNode* ast_root;

extern void lexer_reset(void);
extern void lexer_print_tokens(void);
extern void lexer_print_tokens_json(void);

static void print_json_output(bool parse_ok, bool semantic_ok) {
    bool overall_success = parse_ok && semantic_ok && !has_errors();

    printf("{\n");
    printf("  \"success\": %s,\n", overall_success ? "true" : "false");
    printf("  \"parseSuccess\": %s,\n", parse_ok ? "true" : "false");
    printf("  \"semanticSuccess\": %s,\n", semantic_ok ? "true" : "false");

    printf("  \"tokens\": ");
    lexer_print_tokens_json();
    printf(",\n");

    printf("  \"ast\": ");
    if (parse_ok && ast_root) {
        ast_print_json_string(ast_root);
    } else {
        printf("\"\"");
    }
    printf(",\n");

    printf("  \"symbolTable\": ");
    symtab_print_json();
    printf(",\n");

    printf("  \"tac\": ");
    if (overall_success) {
        tac_print_json();
    } else {
        printf("[]");
    }
    printf(",\n");

    printf("  \"errors\": ");
    print_errors_json();
    printf("\n}\n");
}

int main(int argc, char* argv[]) {
    const char* input_file = NULL;
    bool json_mode = false;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--json") == 0) {
            json_mode = true;
        } else {
            input_file = argv[i];
        }
    }

    if (!input_file) {
        fprintf(stderr, "Usage: %s [--json] <source.mini>\n", argv[0]);
        return 1;
    }

    FILE* fp = fopen(input_file, "r");
    if (!fp) {
        fprintf(stderr, "Error: Could not open source file '%s'\n", input_file);
        return 1;
    }

    error_init();
    lexer_reset();
    yyin = fp;

    int parse_result = yyparse();
    fclose(fp);

    bool parse_ok = (parse_result == 0) && !has_phase_errors(ERR_LEXICAL) && !has_phase_errors(ERR_SYNTAX);
    bool semantic_ok = false;

    if (parse_ok && ast_root) {
        semantic_ok = semantic_analyze(ast_root);
        if (semantic_ok && !has_errors()) {
            tac_generate(ast_root);
        }
    }

    if (json_mode) {
        print_json_output(parse_ok, semantic_ok);
    } else {
        lexer_print_tokens();
        printf("\n");

        if (parse_ok && ast_root) {
            printf("=== Abstract Syntax Tree (AST) ===\n");
            ast_print(ast_root, 0);
            printf("\n");

            symtab_print();
            printf("\n");
        }

        if (has_errors()) {
            printf("=== Compilation Errors ===\n");
            print_all_errors();
            printf("\nCompilation failed.\n");
        } else {
            tac_print();
            printf("\nCompilation succeeded.\n");
        }
    }

    bool final_ok = parse_ok && semantic_ok && !has_errors();

    tac_free();
    symtab_free();
    ast_free(ast_root);

    return final_ok ? 0 : 1;
}