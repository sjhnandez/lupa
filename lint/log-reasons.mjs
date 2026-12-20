// lupa/log-reasons: an error's own text is no reason. Drizzle's message is the whole statement with
// every parameter, and its reason is in `cause`; a refused host's AggregateError has no message at
// all. reasonFor (src/db/reason.ts) says why, and this rule refuses the other ways, by type rather
// than by name, so `failure.message` fails as `error.message` does (AI log, 2026-12-16, "The logs
// left out why a query failed").
//
// Refused, outside reasonFor:
// - reading `message` or `stack` off an Error, as `x.message`, `x['message']` or `{ message } = x`;
// - an Error in a template literal or in `String()`: both give its message;
// - an Error, or a value of unknown type such as `cause`, handed to `console`, on its own, inside a
//   template or `String()`, or in an object or array.
// A value of unknown type elsewhere is fine: `new Error(String(failure))` wraps what was thrown.

const MESSAGE =
  "Say why it failed with reasonFor(error) (src/db/reason.ts): a Drizzle error's message is the " +
  "whole statement with every parameter and its reason is in `cause`, and a refused host's " +
  'AggregateError has no message.';

/** @type {import('eslint').Rule.RuleModule} */
export const logReasons = {
  meta: {
    type: 'problem',
    docs: { description: "Refuse an error's message, stack or text outside reasonFor" },
    messages: { useReasonFor: MESSAGE },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) throw new Error('lupa/log-reasons needs type information.');
    const checker = services.program.getTypeChecker();
    const typeOf = (node) => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));

    /** Whether a type is Error, extends it, or is a union or intersection with such a member. */
    const isError = (type, seen = new Set()) => {
      if (seen.has(type)) return false;
      seen.add(type);
      if (type.isUnionOrIntersection()) return type.types.some((each) => isError(each, seen));
      if (type.getSymbol()?.getName() === 'Error') return true;
      const target = type.target ?? type;
      return Boolean(
        target.isClassOrInterface?.() &&
        checker.getBaseTypes(target).some((base) => isError(base, seen)),
      );
    };
    // TypeFlags.Any | TypeFlags.Unknown
    const isUnknown = (type) => (type.flags & (1 | 2)) !== 0;

    const insideConsole = (node) => {
      for (let at = node.parent; at; at = at.parent) {
        if (at.type === 'CallExpression' && isConsoleCall(at)) return true;
        if (at.type.includes('Function') || at.type === 'Program') return false;
      }
      return false;
    };
    const isConsoleCall = (call) =>
      call.callee.type === 'MemberExpression' &&
      call.callee.object.type === 'Identifier' &&
      call.callee.object.name === 'console';
    const isTextKey = (name) => name === 'message' || name === 'stack';
    const keyName = (property, computed) =>
      !computed && property.type === 'Identifier'
        ? property.name
        : property.type === 'Literal' && typeof property.value === 'string'
          ? property.value
          : undefined;
    const report = (node) => context.report({ node, messageId: 'useReasonFor' });

    /** An Error anywhere, or an unknown value inside a console call. */
    const checkValue = (node) => {
      const type = typeOf(node);
      if (isError(type) || (isUnknown(type) && insideConsole(node))) report(node);
    };

    return {
      MemberExpression(node) {
        if (isTextKey(keyName(node.property, node.computed)) && isError(typeOf(node.object))) {
          report(node);
        }
      },
      'VariableDeclarator[id.type="ObjectPattern"]'(node) {
        if (!node.init || !isError(typeOf(node.init))) return;
        for (const property of node.id.properties) {
          if (property.type === 'Property' && isTextKey(keyName(property.key, property.computed))) {
            report(property);
          }
        }
      },
      TemplateLiteral(node) {
        node.expressions.forEach(checkValue);
      },
      'CallExpression[callee.name="String"]'(node) {
        if (node.arguments[0]) checkValue(node.arguments[0]);
      },
      CallExpression(node) {
        if (!isConsoleCall(node)) return;
        for (const argument of node.arguments) {
          const values =
            argument.type === 'ObjectExpression'
              ? argument.properties.flatMap((p) => (p.type === 'Property' ? [p.value] : []))
              : argument.type === 'ArrayExpression'
                ? argument.elements.filter(Boolean)
                : [argument];
          for (const value of values) {
            const type = typeOf(value);
            if (isError(type) || isUnknown(type)) report(value);
          }
        }
      },
    };
  },
};
