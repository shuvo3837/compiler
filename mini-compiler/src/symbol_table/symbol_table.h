#ifndef SYMBOL_TABLE_H
#define SYMBOL_TABLE_H

#include "../common/types.h"
#include <stdbool.h>

typedef struct Symbol {
    char* name;
    DataType type;
    int scope_level;
    int decl_line;
    bool is_initialized;
    struct Symbol* next;
} Symbol;

void symtab_init(void);
void symtab_enter_scope(void);
void symtab_exit_scope(void);
int symtab_current_scope(void);

// Returns true on success, false if already declared in the CURRENT scope
bool symtab_insert(const char* name, DataType type, int decl_line, bool is_initialized);

// Searches from innermost active scope outward to global scope (0)
Symbol* symtab_lookup(const char* name);

// Searches ONLY the current active scope
Symbol* symtab_lookup_current_scope(const char* name);

// Marks variable as initialized
void symtab_mark_initialized(const char* name);

// Print symbol history table (for UI / debugging) and cleanup
void symtab_print(void);
void symtab_print_json(void);
void symtab_free(void);

#endif // SYMBOL_TABLE_H