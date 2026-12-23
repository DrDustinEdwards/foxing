import { defineConfig } from "oxlint";
import { base, react, node, ignorePatterns } from "@dustinedwards/devkit/oxlint";

export default defineConfig({
  extends: [base, react],
  // devkit's ignore patterns (Oxlint does not carry ignorePatterns through extends).
  ignorePatterns,
  // Capsomer's NativeSelect renders a native <select>, so a label around it labels a control.
  settings: { "jsx-a11y": { components: { NativeSelect: "select" } } },
  rules: {
    // It asks for aria-checked on a native checkbox with role="switch", which ARIA in HTML forbids: the box's own checked
    // state is the switch's.
    "jsx-a11y/role-has-required-aria-props": "off",
  },
  overrides: [
    { files: ["scripts/**", "bin/**", "test/**"], ...node },
    {
      files: ["apps/mobile/**"],
      plugins: react.plugins,
      // The Foxing voice rule for the app's copy: no em or en dash (apps/mobile/lint/no-dashes.mjs).
      jsPlugins: ["./apps/mobile/lint/no-dashes.mjs"],
      rules: {
        "foxing/no-dashes": "error",
        // React Native's TextInput autoFocus opens the keyboard in a sheet or field the reader just
        // opened; the rule is about focus jumping on a web page, which a native app does not have.
        "jsx-a11y/no-autofocus": "off",
      },
    },
  ],
});
