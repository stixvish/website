/** @type {import("@commitlint/types").UserConfig} */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "subject-case": [2, "always", "lower-case"],
    // dependabot writes long lines in commit bodies
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
  },
};
