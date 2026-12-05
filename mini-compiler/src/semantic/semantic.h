#ifndef SEMANTIC_H
#define SEMANTIC_H

#include "../ast/ast.h"
#include <stdbool.h>

// Runs semantic analysis on the AST and populates symbol table & error list.
// Returns true if no semantic errors occurred, false otherwise.
bool semantic_analyze(ASTNode* root);

#endif // SEMANTIC_H