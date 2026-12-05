%{
#include <stdio.h>
#include <stdlib.h>
#include <stdbool.h>
#include "../ast/ast.h"
#include "../common/types.h"
#include "../common/error.h"

extern int yylex(void);
extern int yylineno;
extern char* yytext;

ASTNode* ast_root = NULL;

void yyerror(const char* s) {
    if (yytext && yytext[0] != '\0') {
        report_error(ERR_SYNTAX, yylineno, "%s near '%s'", s, yytext);
    } else {
        report_error(ERR_SYNTAX, yylineno, "%s at end of input", s);
    }
}
%}

%union {
    int int_val;
    double float_val;
    bool bool_val;
    char* str_val;
    DataType data_type;
    ASTNode* node;
}

%token KW_INT KW_FLOAT KW_BOOL KW_IF KW_ELSE KW_WHILE KW_PRINT
%token <int_val> LIT_INT
%token <float_val> LIT_FLOAT
%token <bool_val> LIT_BOOL
%token <str_val> IDENTIFIER

%token OP_EQ_TOK OP_NE_TOK OP_LE_TOK OP_GE_TOK OP_AND_TOK OP_OR_TOK

%type <node> program stmt_list stmt block decl_stmt assign_stmt if_stmt while_stmt print_stmt expr
%type <data_type> type_spec

/* Precedence & Associativity (lowest to highest) */
%right '='
%left OP_OR_TOK
%left OP_AND_TOK
%left OP_EQ_TOK OP_NE_TOK
%left '<' '>' OP_LE_TOK OP_GE_TOK
%left '+' '-'
%left '*' '/' '%'
%right '!' UMINUS

/* Resolve dangling-else ambiguity cleanly */
%nonassoc LOWER_THAN_ELSE
%nonassoc KW_ELSE

%destructor { free($$); } <str_val>

%%

program
    : stmt_list
      {
          ast_root = ast_create_program($1, 1);
          $$ = ast_root;
      }
    | /* empty program */
      {
          ast_root = ast_create_program(NULL, 1);
          $$ = ast_root;
      }
    ;

stmt_list
    : stmt
      {
          $$ = $1;
      }
    | stmt_list stmt
      {
          $$ = ast_append_stmt($1, $2);
      }
    ;

stmt
    : decl_stmt
      { $$ = $1; }
    | assign_stmt
      { $$ = $1; }
    | if_stmt
      { $$ = $1; }
    | while_stmt
      { $$ = $1; }
    | print_stmt
      { $$ = $1; }
    | block
      { $$ = $1; }
    | error ';'
      {
          yyerrok;
          $$ = NULL;
      }
    ;

block
    : '{' stmt_list '}'
      {
          $$ = ast_create_block($2, yylineno);
      }
    | '{' '}'
      {
          $$ = ast_create_block(NULL, yylineno);
      }
    | '{' error '}'
      {
          yyerrok;
          $$ = ast_create_block(NULL, yylineno);
      }
    ;

type_spec
    : KW_INT   { $$ = TYPE_INT; }
    | KW_FLOAT { $$ = TYPE_FLOAT; }
    | KW_BOOL  { $$ = TYPE_BOOL; }
    ;

decl_stmt
    : type_spec IDENTIFIER ';'
      {
          $$ = ast_create_decl($1, $2, NULL, yylineno);
          free($2);
      }
    | type_spec IDENTIFIER '=' expr ';'
      {
          $$ = ast_create_decl($1, $2, $4, yylineno);
          free($2);
      }
    ;

assign_stmt
    : IDENTIFIER '=' expr ';'
      {
          $$ = ast_create_assign($1, $3, yylineno);
          free($1);
      }
    ;

if_stmt
    : KW_IF '(' expr ')' stmt %prec LOWER_THAN_ELSE
      {
          $$ = ast_create_if($3, $5, NULL, yylineno);
      }
    | KW_IF '(' expr ')' stmt KW_ELSE stmt
      {
          $$ = ast_create_if($3, $5, $7, yylineno);
      }
    ;

while_stmt
    : KW_WHILE '(' expr ')' stmt
      {
          $$ = ast_create_while($3, $5, yylineno);
      }
    ;

print_stmt
    : KW_PRINT '(' expr ')' ';'
      {
          $$ = ast_create_print($3, yylineno);
      }
    ;

expr
    : expr '+' expr
      { $$ = ast_create_binary(OP_ADD, $1, $3, yylineno); }
    | expr '-' expr
      { $$ = ast_create_binary(OP_SUB, $1, $3, yylineno); }
    | expr '*' expr
      { $$ = ast_create_binary(OP_MUL, $1, $3, yylineno); }
    | expr '/' expr
      { $$ = ast_create_binary(OP_DIV, $1, $3, yylineno); }
    | expr '%' expr
      { $$ = ast_create_binary(OP_MOD, $1, $3, yylineno); }
    | expr '<' expr
      { $$ = ast_create_binary(OP_LT, $1, $3, yylineno); }
    | expr '>' expr
      { $$ = ast_create_binary(OP_GT, $1, $3, yylineno); }
    | expr OP_LE_TOK expr
      { $$ = ast_create_binary(OP_LE, $1, $3, yylineno); }
    | expr OP_GE_TOK expr
      { $$ = ast_create_binary(OP_GE, $1, $3, yylineno); }
    | expr OP_EQ_TOK expr
      { $$ = ast_create_binary(OP_EQ, $1, $3, yylineno); }
    | expr OP_NE_TOK expr
      { $$ = ast_create_binary(OP_NE, $1, $3, yylineno); }
    | expr OP_AND_TOK expr
      { $$ = ast_create_binary(OP_AND, $1, $3, yylineno); }
    | expr OP_OR_TOK expr
      { $$ = ast_create_binary(OP_OR, $1, $3, yylineno); }
    | '!' expr
      { $$ = ast_create_unary(OP_NOT, $2, yylineno); }
    | '-' expr %prec UMINUS
      { $$ = ast_create_unary(OP_NEG, $2, yylineno); }
    | '(' expr ')'
      { $$ = $2; }
    | LIT_INT
      { $$ = ast_create_int($1, yylineno); }
    | LIT_FLOAT
      { $$ = ast_create_float($1, yylineno); }
    | LIT_BOOL
      { $$ = ast_create_bool($1, yylineno); }
    | IDENTIFIER
      {
          $$ = ast_create_identifier($1, yylineno);
          free($1);
      }
    ;

%%