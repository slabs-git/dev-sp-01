import { describe, expect, it } from "vitest";
import { detectCategory, JOB_CATEGORY_LABEL, JobCategory } from "./category.js";

const CASES: [string, JobCategory][] = [
  ["Senior Software Engineer, Payments", "software"],
  ["Staff Frontend Engineer", "software"],
  ["iOS Developer", "software"],
  ["Site Reliability Engineer (SRE)", "software"],
  ["Clinical Data Analyst", "data"],
  ["Machine Learning Engineer - Ranking", "data"],
  ["Actuarial Analyst", "data"],
  ["Cyber Security Analyst", "it"],
  ["IT Help Desk Technician", "it"],
  ["Product Designer", "design"],
  ["Senior Product Manager, Growth", "product"],
  ["Construction Project Manager", "product"],
  ["Registered Nurse - ICU Nights", "healthcare"],
  ["RN Case Manager", "healthcare"],
  ["Certified Nursing Assistant (CNA)", "healthcare"],
  ["Pharmacy Technician", "healthcare"],
  ["Physical Therapist - Outpatient", "healthcare"],
  ["Medical Assistant", "healthcare"],
  ["Phlebotomist", "healthcare"],
  ["Middle School Math Teacher", "education"],
  ["Preschool Teacher Assistant", "education"],
  ["Associate General Counsel", "legal"],
  ["Paralegal", "legal"],
  ["Staff Accountant", "finance"],
  ["Accounts Payable Specialist", "finance"],
  ["Bank Teller", "finance"],
  ["Mortgage Loan Officer", "finance"],
  ["Technical Recruiter", "people"],
  ["HR Business Partner", "people"],
  ["Customer Service Representative", "support"],
  ["Call Center Agent - Bilingual", "support"],
  ["Retail Sales Associate", "retail"],
  ["Cashier", "retail"],
  ["Store Manager", "retail"],
  ["Enterprise Account Executive", "sales"],
  ["Sales Development Representative (SDR)", "sales"],
  ["Content Marketing Manager", "marketing"],
  ["Mechanical Engineer II", "engineering"],
  ["Quality Engineer", "engineering"],
  ["Server Engineer", "engineering"],
  ["Lab Technician", "science"],
  ["Research Associate, Biology", "science"],
  ["Line Cook", "hospitality"],
  ["Server / Bartender", "hospitality"],
  ["Hotel Front Desk Agent", "hospitality"],
  ["Housekeeper", "hospitality"],
  ["Warehouse Associate - 2nd Shift", "logistics"],
  ["CDL-A Truck Driver", "logistics"],
  ["Delivery Driver", "logistics"],
  ["Forklift Operator", "logistics"],
  ["Electrician Apprentice", "trades"],
  ["HVAC Technician", "trades"],
  ["Maintenance Technician", "trades"],
  ["Janitor", "trades"],
  ["Machine Operator", "manufacturing"],
  ["Production Associate", "manufacturing"],
  ["Administrative Assistant", "admin"],
  ["Receptionist", "admin"],
  ["Business Operations Manager", "operations"],
  ["Chief of Staff", "operations"],
  ["Astronaut", "other"],
];

describe("detectCategory", () => {
  it.each(CASES)("%s -> %s", (title, category) => {
    expect(detectCategory(title)).toBe(category);
  });

  it("labels every category", () => {
    for (const c of JobCategory.options) expect(JOB_CATEGORY_LABEL[c]).toBeTruthy();
  });
});
