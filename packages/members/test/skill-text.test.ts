import { describe, expect, it } from "vitest";
import { skillKey, skillLabel, skillsInText } from "../src/index.js";

describe("skills in job text", () => {
  it("finds skills case-insensitively, with symbols and multi-word names", () => {
    const text =
      "Senior Data Engineer. You'll build pipelines in Python and SQL with dbt and Airflow on AWS, deploy with Kubernetes and Terraform, and set up CI/CD. C++ or C# a plus. Experience with machine learning and A/B testing.";
    expect(skillsInText(text)).toEqual([
      "a/b testing",
      "airflow",
      "aws",
      "c#",
      "c++",
      "ci/cd",
      "dbt",
      "kubernetes",
      "machine learning",
      "python",
      "sql",
      "terraform",
    ]);
  });

  it("ignores ordinary words unless written as the skill", () => {
    expect(skillsInText("We go to market fast, excel at growth and rest on weekends.")).toEqual([]);
    expect(skillsInText("Backend in Go, reporting in Excel and R.")).toEqual(["excel", "go", "r"]);
    expect(skillsInText("Ruby on Rails and Swift for iOS")).toEqual([
      "ios",
      "rails",
      "ruby",
      "swift",
    ]);
  });

  it("doesn't match inside longer words", () => {
    expect(skillsInText("Javascripting, pythonic, awsome, terraformed")).toEqual([]);
  });

  it("folds aliases so profiles and listings compare", () => {
    expect([
      skillKey("K8s"),
      skillKey("golang"),
      skillKey("Postgres"),
      skillKey(" Figma "),
    ]).toEqual(["kubernetes", "go", "postgresql", "figma"]);
    expect(skillsInText("Runs on k8s with Postgres")).toEqual(["kubernetes", "postgresql"]);
  });

  it("labels skills the way people write them", () => {
    expect(["postgresql", "go", "ci/cd", "k8s", "machine learning", "dbt"].map(skillLabel)).toEqual(
      ["PostgreSQL", "Go", "CI/CD", "Kubernetes", "Machine learning", "dbt"],
    );
  });
});
