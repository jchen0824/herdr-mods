import globals from "globals";

export default [
  {
    languageOptions: { globals: globals.nodeBuiltin },
    rules: {
      "no-undef": "error",
      "no-unreachable": "error",
      // Destructuring drops fields such as HC_TERMINAL_ID from a copied object.
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    files: ["mods/revive/main.js"],
    // The Herdr dialog host provides the GPUI window.
    languageOptions: { globals: { window: "readonly" } },
  },
];
