import ts from 'typescript5';

const branches = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

interface Measurement {
  file: string;
  name: string;
  line: number;
  lines: number;
  complexity: number;
}

/** Each function owns its decisions. Nested callbacks have separate entries. */
export function measureFunctions(file: string, text: string): Measurement[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const rows: Measurement[] = [];
  const lineOf = (offset: number) => source.getLineAndCharacterOfPosition(offset).line + 1;
  function visit(node: ts.Node, owner?: Measurement) {
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      const line = lineOf(node.getStart(source));
      const name =
        node.name ??
        (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent)
          ? node.parent.name
          : undefined);
      owner = {
        file,
        name: name?.getText(source) ?? '<anonymous>',
        line,
        lines: lineOf(node.end) - line + 1,
        complexity: 1,
      };
      rows.push(owner);
    } else if (owner && branches.has(node.kind)) {
      owner.complexity++;
    }
    ts.forEachChild(node, (child) => visit(child, owner));
  }
  visit(source);
  return rows;
}
