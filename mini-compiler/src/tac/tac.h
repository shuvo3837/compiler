#ifndef TAC_H
#define TAC_H

#include "../ast/ast.h"

void tac_init(void);
void tac_generate(const ASTNode* root);
void tac_print(void);
void tac_print_json(void);
void tac_free(void);

#endif // TAC_H