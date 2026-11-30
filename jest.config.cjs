module.exports = {
  testEnvironment: "node",
  testMatch: ["**/*.test.ts?(x)"],
  transform: { "^.+\\.tsx?$": ["ts-jest", { tsconfig: "tsconfig.jest.json" }] },
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
};
