import { describe, expect, it } from "vitest";
import { detectVisaSponsorship } from "./visa.js";

describe("detectVisaSponsorship", () => {
  it.each([
    "Visa sponsorship: We do sponsor visas! However, we aren't able to successfully sponsor visas for every role and every candidate.",
    "We sponsor H-1B visas and will support your green card process.",
    "Visa sponsorship is available for this position.",
    "Visa sponsorship may be available for exceptional candidates.",
    "We are open to sponsoring visas for this role.",
    "Benefits include relocation and visa sponsorship.",
    "We offer visa sponsorship and relocation assistance to Berlin.",
    "Visa sponsorship: Yes",
    "We welcome applications from candidates who require visa sponsorship.",
    "We're happy to sponsor work permits for the right person.",
  ])("yes: %s", (text) => {
    expect(detectVisaSponsorship(text)).toBe("yes");
  });

  it.each([
    "We are unable to sponsor visas for this role.",
    "This position is not eligible for visa sponsorship.",
    "Candidates must be authorized to work in the US without the need for current or future visa sponsorship.",
    "We do not offer H-1B sponsorship at this time.",
    "Applicants must have the right to work in the UK; no visa sponsorship is available.",
    "Visa sponsorship is not available for this position.",
    "We can’t sponsor work authorization now or in the future.",
    "Visa sponsorship: No",
    "Samepath will not be able to provide immigration sponsorship for this role.",
  ])("no: %s", (text) => {
    expect(detectVisaSponsorship(text)).toBe("no");
  });

  it.each([
    "",
    null,
    "You'll manage relationships with event sponsors and partners.",
    "We sponsor hackathons and open source projects.",
    "As executive sponsor, you will drive the migration.",
    "If you require visa sponsorship, please let us know in your application.",
    "Great benefits, remote friendly, and a 401(k) match.",
    "We can't sponsor visas for every role, so please tell us about your situation.",
  ])("unknown: %s", (text) => {
    expect(detectVisaSponsorship(text)).toBe("unknown");
  });

  it("reads a sentence that runs across a bullet list's lines on its own", () => {
    const text = [
      "What we offer",
      "Competitive salary",
      "Visa sponsorship available",
      "Requirements",
      "5+ years of experience",
    ].join("\n");
    expect(detectVisaSponsorship(text)).toBe("yes");
  });
});
