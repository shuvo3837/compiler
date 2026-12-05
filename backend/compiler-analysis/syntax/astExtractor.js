export function extractClangAst(output, { filtered = false } = {}) {
  const hasTranslationUnit = /\bTranslationUnitDecl\b/.test(output)
  const hasFilteredDeclaration = filtered
    && /\b(?:FunctionDecl|CXXRecordDecl|RecordDecl|VarDecl|EnumDecl|NamespaceDecl|CXXMethodDecl)\b/.test(output)
  const available = hasTranslationUnit || hasFilteredDeclaration
  const nodeCount = output.split(/\r?\n/)
    .filter((line) => /(?:TranslationUnitDecl|(?:Typedef|Record|Enum|Function|Var|Parm|Field|CXXRecord|Namespace|Class|CXXMethod|CompoundStmt|ReturnStmt|DeclRefExpr|IntegerLiteral|StringLiteral|BinaryOperator|CallExpr|IfStmt|ForStmt)Decl|Stmt|Expr)\b/.test(line))
    .length
  return {
    available,
    kind: hasTranslationUnit
      ? 'Clang compiler AST dump'
      : hasFilteredDeclaration ? 'Clang declaration-filtered AST dump' : null,
    nodeCount: available ? nodeCount : 0,
    text: available ? output : '',
  }
}

export function syntaxSummary(diagnostics) {
  return diagnostics.length
    ? diagnostics.map((item) => `${item.line ?? '?'}:${item.column ?? '?'} ${item.message}`).join('\n')
    : 'No parser errors were reported.'
}
