%{
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>
#include "../ast/ast.h"
#include "../common/error.h"
#include "parser.tab.h"

#define MAX_TOKENS 4096

typedef struct {
    char lexeme[128];
    char token_type[64];
    int line;
} TokenRecord;

static TokenRecord token_list[MAX_TOKENS];
static int token_count = 0;

void lexer_reset(void) {
    token_count = 0;
    yylineno = 1;
}

static void record_token(const char* type, const char* text, int line) {
    if (token_count >= MAX_TOKENS) return;
    strncpy(token_list[token_count].lexeme, text, sizeof(token_list[token_count].lexeme) - 1);
    token_list[token_count].lexeme[sizeof(token_list[token_count].lexeme) - 1] = '\0';

    strncpy(token_list[token_count].token_type, type, sizeof(token_list[token_count].token_type) - 1);
    token_list[token_count].token_type[sizeof(token_list[token_count].token_type) - 1] = '\0';

    token_list[token_count].line = line;
    token_count++;
}

void lexer_print_tokens(void) {
    printf("=== Tokens ===\n");
    printf("%-18s %-20s %-8s\n", "Lexeme", "Token Type", "Line");
    printf("------------------------------------------------\n");
    for (int i = 0; i < token_count; i++) {
        printf("%-18s %-20s %-8d\n",
               token_list[i].lexeme,
               token_list[i].token_type,
               token_list[i].line);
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

void lexer_print_tokens_json(void) {
    printf("[\n");
    for (int i = 0; i < token_count; i++) {
        printf("    {\"lexeme\": \"");
        print_json_escaped(token_list[i].lexeme);
        printf("\", \"type\": \"%s\", \"line\": %d}%s\n",
               token_list[i].token_type,
               token_list[i].line,
               (i + 1 < token_count) ? "," : "");
    }
    printf("  ]");
}

static char* dup_yytext(const char* s) {
    size_t len = strlen(s) + 1;
    char* copy = (char*)malloc(len);
    if (copy) memcpy(copy, s, len);
    return copy;
}
%}

%option noyywrap
%option yylineno

%x COMMENT

DIGIT       [0-9]
LETTER      [a-zA-Z_]
ID          {LETTER}({LETTER}|{DIGIT})*
INT_LIT     {DIGIT}+
FLOAT_LIT   {DIGIT}+\.{DIGIT}+

%%

"//"[^\n]*              { /* Single-line comment ignored */ }
"/*"                    { BEGIN(COMMENT); }
<COMMENT>"*/"           { BEGIN(INITIAL); }
<COMMENT>\n             { /* yylineno increments automatically */ }
<COMMENT>.              { /* Ignore comment characters */ }
<COMMENT><<EOF>>        {
                          report_error(ERR_LEXICAL, yylineno, "Unterminated block comment");
                          BEGIN(INITIAL);
                          return 0;
                        }

[ \t\r\n]+              { /* Whitespace ignored */ }

"int"                   { record_token("KEYWORD_INT", yytext, yylineno); return KW_INT; }
"float"                 { record_token("KEYWORD_FLOAT", yytext, yylineno); return KW_FLOAT; }
"bool"                  { record_token("KEYWORD_BOOL", yytext, yylineno); return KW_BOOL; }
"if"                    { record_token("KEYWORD_IF", yytext, yylineno); return KW_IF; }
"else"                  { record_token("KEYWORD_ELSE", yytext, yylineno); return KW_ELSE; }
"while"                 { record_token("KEYWORD_WHILE", yytext, yylineno); return KW_WHILE; }
"print"                 { record_token("KEYWORD_PRINT", yytext, yylineno); return KW_PRINT; }
"true"                  { record_token("BOOL_LITERAL", yytext, yylineno); yylval.bool_val = true; return LIT_BOOL; }
"false"                 { record_token("BOOL_LITERAL", yytext, yylineno); yylval.bool_val = false; return LIT_BOOL; }

{FLOAT_LIT}             { record_token("FLOAT_LITERAL", yytext, yylineno); yylval.float_val = atof(yytext); return LIT_FLOAT; }
{INT_LIT}               { record_token("INT_LITERAL", yytext, yylineno); yylval.int_val = atoi(yytext); return LIT_INT; }
{ID}                    { record_token("IDENTIFIER", yytext, yylineno); yylval.str_val = dup_yytext(yytext); return IDENTIFIER; }

"=="                    { record_token("OP_EQ", yytext, yylineno); return OP_EQ_TOK; }
"!="                    { record_token("OP_NE", yytext, yylineno); return OP_NE_TOK; }
"<="                    { record_token("OP_LE", yytext, yylineno); return OP_LE_TOK; }
">="                    { record_token("OP_GE", yytext, yylineno); return OP_GE_TOK; }
"&&"                    { record_token("OP_AND", yytext, yylineno); return OP_AND_TOK; }
"||"                    { record_token("OP_OR", yytext, yylineno); return OP_OR_TOK; }

"="                     { record_token("ASSIGN", yytext, yylineno); return '='; }
"+"                     { record_token("OP_ADD", yytext, yylineno); return '+'; }
"-"                     { record_token("OP_SUB", yytext, yylineno); return '-'; }
"*"                     { record_token("OP_MUL", yytext, yylineno); return '*'; }
"/"                     { record_token("OP_DIV", yytext, yylineno); return '/'; }
"%"                     { record_token("OP_MOD", yytext, yylineno); return '%'; }
"<"                     { record_token("OP_LT", yytext, yylineno); return '<'; }
">"                     { record_token("OP_GT", yytext, yylineno); return '>'; }
"!"                     { record_token("OP_NOT", yytext, yylineno); return '!'; }

"{"                     { record_token("LBRACE", yytext, yylineno); return '{'; }
"}"                     { record_token("RBRACE", yytext, yylineno); return '}'; }
"("                     { record_token("LPAREN", yytext, yylineno); return '('; }
")"                     { record_token("RPAREN", yytext, yylineno); return ')'; }
";"                     { record_token("SEMICOLON", yytext, yylineno); return ';'; }

.                       {
                          report_error(ERR_LEXICAL, yylineno, "Invalid token '%s'", yytext);
                        }

%%