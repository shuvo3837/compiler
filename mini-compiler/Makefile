CC = gcc
CFLAGS = -Wall -Wextra -std=c11 -Isrc -Igenerated
FLEX = flex
BISON = bison

GEN_DIR = generated
BUILD_DIR = build
TARGET = $(BUILD_DIR)/minic

LEX_SRC = src/lexer/lexer.l
YACC_SRC = src/parser/parser.y

LEX_OUT = $(GEN_DIR)/lex.yy.c
YACC_C = $(GEN_DIR)/parser.tab.c
YACC_H = $(GEN_DIR)/parser.tab.h

C_SRCS = \
	src/main.c \
	src/common/error.c \
	src/ast/ast.c \
	src/symbol_table/symbol_table.c \
	src/semantic/semantic.c \
	src/tac/tac.c

all: dirs $(TARGET)

dirs:
	@mkdir -p $(GEN_DIR) $(BUILD_DIR)

$(YACC_C) $(YACC_H): $(YACC_SRC)
	$(BISON) -d -o $(YACC_C) $(YACC_SRC)

$(LEX_OUT): $(LEX_SRC) $(YACC_H)
	$(FLEX) -o $(LEX_OUT) $(LEX_SRC)

$(TARGET): $(YACC_C) $(LEX_OUT) $(C_SRCS)
	$(CC) $(CFLAGS) -o $(TARGET) $(YACC_C) $(LEX_OUT) $(C_SRCS)

clean:
	rm -rf $(GEN_DIR)/*.c $(GEN_DIR)/*.h $(BUILD_DIR)/minic $(BUILD_DIR)/minic.exe

.PHONY: all dirs clean