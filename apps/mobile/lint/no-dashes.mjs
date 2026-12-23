const DASH = /[\u2013\u2014]/;
const message =
  "Em dash and en dash not allowed. Use a comma, period, colon, or a plain hyphen for ranges.";

const noDashes = {
  meta: { type: "problem", docs: { description: "Disallow em and en dashes in copy" } },
  create(context) {
    const check = (node, text) => {
      if (typeof text === "string" && DASH.test(text)) context.report({ node, message });
    };
    return {
      // As written: a typed dash is copy, while an escaped one (\\u2014) is data, such as a book's own text.
      Literal: (node) => check(node, node.raw),
      TemplateElement: (node) => check(node, node.value.raw),
      JSXText: (node) => check(node, node.value),
    };
  },
};

export default {
  meta: { name: "foxing" },
  rules: { "no-dashes": noDashes },
};
