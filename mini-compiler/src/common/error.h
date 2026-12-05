#ifndef ERROR_H
#define ERROR_H

#include <stdbool.h>

typedef enum {
    ERR_LEXICAL,
    ERR_SYNTAX,
    ERR_SEMANTIC
} ErrorPhase;

typedef struct {
    ErrorPhase phase;
    int line;
    char message[256];
} CompilerError;

void error_init(void);
void report_error(ErrorPhase phase, int line, const char* format, ...);
bool has_errors(void);
bool has_phase_errors(ErrorPhase phase);
int get_error_count(void);
const CompilerError* get_error_at(int index);
void print_all_errors(void);
void print_errors_json(void);

#endif // ERROR_H