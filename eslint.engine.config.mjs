// The engine's scripts, checked for one thing: a name used that nothing
// defines. A date reader added on 28 Nov used a constant that existed only
// in another file; the error was caught by its own try and the step did
// nothing, round after round, without a word. This is run on every push
// (checks.yml) and fails it.
import globals from "globals";

export default [
  {
    files: ["*.mjs"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node, ...globals.browser, chrome: "readonly" } },
    rules: { "no-undef": "error" },
  },
];
