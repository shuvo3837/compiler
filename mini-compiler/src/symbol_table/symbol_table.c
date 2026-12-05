#include "symbol_table.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_SCOPE_DEPTH 64
#define MAX_HISTORY_ENTRIES 512

typedef struct {
    char name[128];
    DataType type;
    int scope_level;
    int decl_line;
} SymbolRecord;

static Symbol* scope_stack[MAX_SCOPE_DEPTH];
static int current_scope_level = 0;

// Keeps a permanent record of all symbols declared during compilation for UI display
static SymbolRecord symbol_history[MAX_HISTORY_ENTRIES];
static int history_count = 0;

static char* str_dup(const char* s) {
    if (!s) return NULL;
    size_t len = strlen(s) + 1;
    char* copy = (char*)malloc(len);
    if (copy) {
        memcpy(copy, s, len);
    }
    return copy;
}

void symtab_init(void) {
    for (int i = 0; i < MAX_SCOPE_DEPTH; i++) {
        scope_stack[i] = NULL;
    }
    current_scope_level = 0;
    history_count = 0;
}

void symtab_enter_scope(void) {
    if (current_scope_level + 1 >= MAX_SCOPE_DEPTH) {
        fprintf(stderr, "Fatal: Maximum nested scope depth exceeded\n");
        exit(1);
    }
    current_scope_level++;
    scope_stack[current_scope_level] = NULL;
}

void symtab_exit_scope(void) {
    if (current_scope_level <= 0) return;

    Symbol* curr = scope_stack[current_scope_level];
    while (curr) {
        Symbol* next = curr->next;
        free(curr->name);
        free(curr);
        curr = next;
    }
    scope_stack[current_scope_level] = NULL;
    current_scope_level--;
}

int symtab_current_scope(void) {
    return current_scope_level;
}

Symbol* symtab_lookup_current_scope(const char* name) {
    if (!name) return NULL;
    Symbol* curr = scope_stack[current_scope_level];
    while (curr) {
        if (strcmp(curr->name, name) == 0) {
            return curr;
        }
        curr = curr->next;
    }
    return NULL;
}

Symbol* symtab_lookup(const char* name) {
    if (!name) return NULL;
    for (int level = current_scope_level; level >= 0; level--) {
        Symbol* curr = scope_stack[level];
        while (curr) {
            if (strcmp(curr->name, name) == 0) {
                return curr;
            }
            curr = curr->next;
        }
    }
    return NULL;
}

bool symtab_insert(const char* name, DataType type, int decl_line, bool is_initialized) {
    if (symtab_lookup_current_scope(name) != NULL) {
        return false; // Redeclaration in the same scope
    }

    Symbol* sym = (Symbol*)malloc(sizeof(Symbol));
    if (!sym) {
        fprintf(stderr, "Fatal: Out of memory allocating Symbol\n");
        exit(1);
    }

    sym->name = str_dup(name);
    sym->type = type;
    sym->scope_level = current_scope_level;
    sym->decl_line = decl_line;
    sym->is_initialized = is_initialized;
    sym->next = scope_stack[current_scope_level];
    scope_stack[current_scope_level] = sym;

    if (history_count < MAX_HISTORY_ENTRIES) {
        strncpy(symbol_history[history_count].name, name, sizeof(symbol_history[history_count].name) - 1);
        symbol_history[history_count].name[sizeof(symbol_history[history_count].name) - 1] = '\0';
        symbol_history[history_count].type = type;
        symbol_history[history_count].scope_level = current_scope_level;
        symbol_history[history_count].decl_line = decl_line;
        history_count++;
    }

    return true;
}

void symtab_mark_initialized(const char* name) {
    Symbol* sym = symtab_lookup(name);
    if (sym) {
        sym->is_initialized = true;
    }
}

void symtab_print(void) {
    printf("=== Symbol Table ===\n");
    printf("%-16s %-10s %-8s %-10s\n", "Name", "Type", "Scope", "Decl Line");
    printf("------------------------------------------------\n");
    for (int i = 0; i < history_count; i++) {
        printf("%-16s %-10s %-8d %-10d\n",
               symbol_history[i].name,
               data_type_to_string(symbol_history[i].type),
               symbol_history[i].scope_level,
               symbol_history[i].decl_line);
    }
}

void symtab_print_json(void) {
    printf("[\n");
    for (int i = 0; i < history_count; i++) {
        printf("    {\"name\": \"%s\", \"type\": \"%s\", \"scope\": %d, \"line\": %d}%s\n",
               symbol_history[i].name,
               data_type_to_string(symbol_history[i].type),
               symbol_history[i].scope_level,
               symbol_history[i].decl_line,
               (i + 1 < history_count) ? "," : "");
    }
    printf("  ]");
}

void symtab_free(void) {
    for (int level = current_scope_level; level >= 0; level--) {
        Symbol* curr = scope_stack[level];
        while (curr) {
            Symbol* next = curr->next;
            free(curr->name);
            free(curr);
            curr = next;
        }
        scope_stack[level] = NULL;
    }
    current_scope_level = 0;
}