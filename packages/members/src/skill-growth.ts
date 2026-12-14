/**
 * Ways to make skills a person already has go further: pair a skill with AI, prove it with a
 * certification, or deepen it with a course. Ideas come from a hand-checked catalog, never from a
 * model, so every name and link is real. Skills the catalog doesn't name get ideas for their skill
 * type instead (see card.ts), shown once so two "craft" skills don't repeat the same advice.
 */
import { skillStats, skillType, type SkillType } from "./card.js";
import type { ProfileBlock } from "./profile.js";
import { skillKey } from "./skill-text.js";

export const GROWTH_KINDS = ["ai", "cert", "learn"] as const;
export type GrowthKind = (typeof GROWTH_KINDS)[number];
export const GROWTH_KIND_LABEL: Record<GrowthKind, string> = {
  ai: "Pair it with AI",
  cert: "Prove it",
  learn: "Go deeper",
};

/** "free": free to learn and to finish. "free-to-learn": free material, paid exam or certificate. */
export type GrowthCost = "free" | "free-to-learn" | "paid";
export const GROWTH_COST_LABEL: Record<GrowthCost, string> = {
  free: "Free",
  "free-to-learn": "Free to learn, paid exam",
  paid: "Paid",
};

export interface GrowthIdea {
  kind: GrowthKind;
  title: string;
  /** Who offers it. Left out for an AI idea that is a way of working, not a product. */
  by?: string;
  cost: GrowthCost;
  /** One or two sentences: what to do and why it helps this skill stand out. */
  why: string;
  url: string;
  /**
   * Short names that show the person already has it when one appears in a block title or org
   * ("CKA", "Security+"). Matched as whole words, case-insensitively.
   */
  knownAs?: string[];
}

type Entry = Partial<Record<GrowthKind, GrowthIdea>>;

const ai = (title: string, why: string, url: string, by?: string): GrowthIdea => ({
  kind: "ai",
  title,
  why,
  url,
  cost: "free",
  ...(by ? { by } : {}),
});
const cert = (
  title: string,
  by: string,
  url: string,
  why: string,
  knownAs: string[],
  cost: GrowthCost = "paid",
): GrowthIdea => ({ kind: "cert", title, by, url, why, knownAs, cost });
const learn = (
  title: string,
  by: string,
  url: string,
  why: string,
  cost: GrowthCost = "free",
): GrowthIdea => ({ kind: "learn", title, by, url, why, cost });

// --- Shared ideas ------------------------------------------------------------------------------

const AI_FOR_EVERYONE = learn(
  "AI For Everyone",
  "DeepLearning.AI on Coursera",
  "https://www.coursera.org/learn/ai-for-everyone",
  "A short, non-technical course on what AI can and can't do at work, so you can talk about it with confidence in interviews.",
  "free-to-learn",
);
const AWS_ML = cert(
  "AWS Certified Machine Learning Engineer – Associate",
  "Amazon Web Services",
  "https://aws.amazon.com/certification/certified-machine-learning-engineer-associate/",
  "Shows you can take a model from data to production on AWS, which is what most applied ML roles screen for.",
  ["MLA-C01", "AWS Machine Learning Engineer"],
);
const CKA = cert(
  "Certified Kubernetes Administrator (CKA)",
  "The Linux Foundation and CNCF",
  "https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/",
  "A hands-on exam in a live cluster, so it proves you can do the work, not just recall it.",
  ["CKA"],
);
const SECURITY_PLUS = cert(
  "CompTIA Security+",
  "CompTIA",
  "https://www.comptia.org/en-us/certifications/security/",
  "The most requested entry security certification, and a baseline many security and government roles ask for by name.",
  ["Security+"],
);
const OWASP_LLM = ai(
  "Secure AI features with the OWASP Top 10 for LLM Applications",
  "Prompt injection, data leaks and over-trusted agents are new attack paths. Review an app against the list and write up what you fixed.",
  "https://genai.owasp.org/llm-top-10/",
  "OWASP",
);
const PMP = cert(
  "Project Management Professional (PMP)",
  "Project Management Institute",
  "https://www.pmi.org/certifications/project-management-pmp",
  "The project credential employers search for most; it needs documented project experience, which your blocks already show.",
  ["PMP"],
);
const PMI_CPMAI = cert(
  "PMI Certified Professional in Managing AI (PMI-CPMAI)",
  "Project Management Institute",
  "https://www.pmi.org/certifications/ai-project-management-cpmai",
  "A method for running AI and data projects, for people who manage delivery rather than build models.",
  ["CPMAI"],
);
const DLAI_SHORT = learn(
  "Short courses on building with LLMs",
  "DeepLearning.AI",
  "https://www.deeplearning.ai/short-courses/",
  "One- to two-hour courses on agents, retrieval and evaluation, taught with the companies that make the tools.",
);

// --- Per skill ---------------------------------------------------------------------------------

/** Keys are skillKey() forms: lower case, aliases folded ("k8s" is "kubernetes"). */
const CATALOG: Record<string, Entry> = {
  python: {
    ai: ai(
      "Build a small tool on an LLM API",
      "Python is the default language for AI work. Write a script that calls a model to sort, summarize or extract something real, then add it as a project block with what it saved.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "PCAP – Certified Associate Python Programmer",
      "Python Institute",
      "https://pythoninstitute.org/pcap",
      "A vendor-neutral check of core Python, useful when your Python was learned on the job and has no degree behind it.",
      ["PCAP"],
    ),
    learn: learn(
      "CS50’s Introduction to Artificial Intelligence with Python",
      "Harvard University",
      "https://cs50.harvard.edu/ai/",
      "Search, probability, machine learning and neural networks, built up in Python projects you can show.",
    ),
  },
  javascript: {
    ai: ai(
      "Ship an AI feature in a web app",
      "Add streaming chat, smart search or form autofill to something you built. Product teams hiring for web roles now ask who has shipped one.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    learn: learn(
      "Full Stack Open",
      "University of Helsinki",
      "https://fullstackopen.com/en/",
      "React, Node.js, TypeScript, testing and CI in one free course with university credit available.",
    ),
  },
  typescript: {
    learn: learn(
      "Full Stack Open",
      "University of Helsinki",
      "https://fullstackopen.com/en/",
      "Has a full TypeScript part on top of React and Node.js. Free, with university credit available.",
    ),
  },
  react: {
    ai: ai(
      "Go from design to component with AI, then fix it by hand",
      "Generate a first draft of a component from a design, then make it accessible and fast yourself. Show the before and after: the fixing is the skill employers want.",
      "https://www.w3.org/WAI/ARIA/apg/",
    ),
    cert: cert(
      "Meta Front-End Developer Professional Certificate",
      "Meta on Coursera",
      "https://www.coursera.org/professional-certificates/meta-front-end-developer",
      "A React-focused certificate with a portfolio project at the end.",
      ["Meta Front-End"],
      "free-to-learn",
    ),
  },
  java: {
    cert: cert(
      "Oracle Certified Professional: Java SE 21 Developer",
      "Oracle",
      "https://blogs.oracle.com/oracleuniversity/post/announcing-oracle-certified-professional-java-se-21-developer-exam-and-java-se-21-programming-complete-course",
      "The standard Java credential; large employers and consultancies often list it.",
      ["OCP", "1Z0-830"],
    ),
  },
  swift: {
    ai: ai(
      "Use Apple’s on-device Foundation Models",
      "Apple’s Foundation Models framework runs a language model on the device, with no server or API key. Add one private AI feature to an app you have.",
      "https://developer.apple.com/documentation/foundationmodels",
      "Apple",
    ),
    learn: learn(
      "Develop in Swift tutorials",
      "Apple",
      "https://developer.apple.com/tutorials/develop-in-swift",
      "Apple’s own path through Swift and SwiftUI.",
    ),
  },
  ios: {
    ai: ai(
      "Use Apple’s on-device Foundation Models",
      "Apple’s Foundation Models framework runs a language model on the device, with no server or API key. Add one private AI feature to an app you have.",
      "https://developer.apple.com/documentation/foundationmodels",
      "Apple",
    ),
  },
  android: {
    ai: ai(
      "Add on-device AI with ML Kit’s GenAI APIs",
      "Summaries, proofreading and image descriptions that run on the phone through Gemini Nano. A small feature in a published app is a strong portfolio piece.",
      "https://developers.google.com/ml-kit/genai",
      "Google",
    ),
    learn: learn(
      "Android Basics with Compose",
      "Google",
      "https://developer.android.com/courses/android-basics-compose/course",
      "Google’s free course on Kotlin and Jetpack Compose, the way Android apps are built now.",
    ),
  },
  testing: {
    ai: ai(
      "Let AI draft tests, and own the edge cases",
      "Have an assistant write the obvious cases, then add the ones it missed. Track coverage or escaped bugs before and after and put the number in a block.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "ISTQB Certified Tester Foundation Level",
      "ISTQB",
      "https://istqb.org/certifications/certified-tester-foundation-level-ctfl-v4-0",
      "The common testing credential worldwide, and often a filter for QA roles outside the US.",
      ["ISTQB", "CTFL"],
    ),
  },
  sql: {
    ai: ai(
      "Pair text-to-SQL with careful review",
      "Let AI draft queries, then check joins, filters and row counts yourself. Being the person who catches the wrong number is worth more than writing it fast.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    learn: learn(
      "CS50’s Introduction to Databases with SQL",
      "Harvard University",
      "https://cs50.harvard.edu/sql/",
      "Design, indexing, views and optimization, past the SELECT basics.",
    ),
    cert: cert(
      "Google Data Analytics Professional Certificate",
      "Google on Coursera",
      "https://www.coursera.org/professional-certificates/google-data-analytics",
      "Covers SQL, spreadsheets and dashboards, and includes an AI module; a common first credential for analyst roles.",
      ["Google Data Analytics"],
      "free-to-learn",
    ),
  },
  "machine learning": {
    ai: ai(
      "Add LLM evaluation to your ML work",
      "Teams shipping LLM features need people who can measure them. Build an eval set and scoring for one LLM task, the way you would for a classic model.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: AWS_ML,
    learn: learn(
      "Machine Learning Specialization",
      "DeepLearning.AI and Stanford on Coursera",
      "https://www.coursera.org/specializations/machine-learning-introduction",
      "Andrew Ng’s updated course; good for filling gaps if you learned ML on the job.",
      "free-to-learn",
    ),
  },
  pytorch: {
    ai: ai(
      "Fine-tune a small open model",
      "Fine-tune an open-weight model on a narrow task and compare it with prompting a large one. The comparison is the interesting part to show.",
      "https://huggingface.co/learn/llm-course",
    ),
    learn: learn(
      "LLM Course",
      "Hugging Face",
      "https://huggingface.co/learn/llm-course",
      "Transformers, fine-tuning and sharing models, with code you can run.",
    ),
  },
  tensorflow: {
    learn: learn(
      "LLM Course",
      "Hugging Face",
      "https://huggingface.co/learn/llm-course",
      "Transformers and fine-tuning, a natural next step from TensorFlow models.",
    ),
  },
  llms: {
    ai: ai(
      "Build and evaluate an agent",
      "An agent that uses tools, with tests that show when it fails. Evaluation is the part most candidates skip.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "Databricks Certified Generative AI Engineer Associate",
      "Databricks",
      "https://www.databricks.com/learn/certification/genai-engineer-associate",
      "Covers retrieval, chains, evaluation and serving LLM apps on a platform many data teams use.",
      ["Generative AI Engineer"],
    ),
    learn: DLAI_SHORT,
  },
  nlp: {
    learn: learn(
      "LLM Course",
      "Hugging Face",
      "https://huggingface.co/learn/llm-course",
      "How transformer models work and how to fine-tune them for language tasks.",
    ),
  },
  spark: {
    cert: cert(
      "Databricks Certified Data Engineer Associate",
      "Databricks",
      "https://www.databricks.com/learn/certification/data-engineer-associate",
      "Spark and lakehouse pipelines on the platform most Spark jobs now run on.",
      ["Databricks Data Engineer"],
    ),
  },
  snowflake: {
    ai: ai(
      "Use Snowflake Cortex AI functions in SQL",
      "Summarize, classify or extract from text columns with SQL functions that call a model, without moving data out.",
      "https://docs.snowflake.com/en/user-guide/snowflake-cortex/aisql",
      "Snowflake",
    ),
    cert: cert(
      "SnowPro Core Certification",
      "Snowflake",
      "https://learn.snowflake.com/en/certifications/snowpro-core/",
      "The base Snowflake credential, often listed for analytics engineering roles.",
      ["SnowPro"],
    ),
  },
  dbt: {
    ai: ai(
      "Let AI write model docs and tests, then review them",
      "Generate descriptions and tests for undocumented models, then correct them. A documented project is easy to show and rare.",
      "https://docs.getdbt.com/docs/build/documentation",
    ),
    cert: cert(
      "dbt Analytics Engineering Certification",
      "dbt Labs",
      "https://www.getdbt.com/certifications",
      "Proves modeling, testing and deployment with dbt.",
      ["dbt Certified"],
    ),
  },
  airflow: {
    cert: cert(
      "Astronomer Certification for Apache Airflow",
      "Astronomer",
      "https://www.astronomer.io/certification/",
      "Fundamentals and DAG authoring exams from the main company behind Airflow.",
      ["Astronomer"],
    ),
  },
  kafka: {
    cert: cert(
      "Confluent Certified Developer for Apache Kafka",
      "Confluent",
      "https://www.confluent.io/certification/",
      "Proves you can build producers, consumers and streams, from the company founded by Kafka’s creators.",
      ["CCDAK"],
    ),
  },
  "power bi": {
    ai: ai(
      "Use Copilot in Power BI, and check its numbers",
      "Draft reports and DAX with Copilot, then verify them. Write up one report you built faster and how you confirmed it was right.",
      "https://learn.microsoft.com/en-us/power-bi/create-reports/copilot-introduction",
      "Microsoft",
    ),
    cert: cert(
      "Microsoft Certified: Power BI Data Analyst Associate (PL-300)",
      "Microsoft",
      "https://learn.microsoft.com/en-us/credentials/certifications/data-analyst-associate/",
      "The Power BI credential employers name most often.",
      ["PL-300"],
      "free-to-learn",
    ),
  },
  tableau: {
    cert: cert(
      "Tableau Certified Data Analyst",
      "Tableau",
      "https://www.tableau.com/learn/certification/certified-data-analyst",
      "Proves analysis and dashboard skills beyond building charts.",
      ["Tableau Certified"],
    ),
  },
  excel: {
    ai: ai(
      "Use Copilot and Python in Excel",
      "Let Copilot draft formulas and summaries, and use Python in Excel for analysis that used to need a separate tool. Show one workbook that got faster.",
      "https://support.microsoft.com/en-us/office/get-started-with-python-in-excel-a33fbcbe-065b-41d3-82cf-23d05397f53d",
      "Microsoft",
    ),
  },
  aws: {
    ai: ai(
      "Build a small app on Amazon Bedrock",
      "Call a hosted model from AWS with the IAM, logging and cost controls you already know. Cloud skill plus AI is a common pairing in job listings.",
      "https://aws.amazon.com/bedrock/",
      "Amazon Web Services",
    ),
    cert: cert(
      "AWS Certified Solutions Architect – Associate",
      "Amazon Web Services",
      "https://aws.amazon.com/certification/certified-solutions-architect-associate/",
      "The most widely asked-for cloud certification.",
      ["SAA-C03", "AWS Solutions Architect"],
    ),
    learn: learn(
      "AWS Skill Builder",
      "Amazon Web Services",
      "https://skillbuilder.aws/",
      "Free courses and labs for every AWS exam, including the AI Practitioner one.",
    ),
  },
  "google cloud": {
    ai: ai(
      "Build with Vertex AI",
      "Call Gemini models from Google Cloud with the security and billing setup you already know.",
      "https://cloud.google.com/vertex-ai",
      "Google Cloud",
    ),
    cert: cert(
      "Google Cloud Professional Cloud Architect",
      "Google Cloud",
      "https://cloud.google.com/learn/certification/cloud-architect",
      "Google Cloud’s best-known certification for designing systems.",
      ["Professional Cloud Architect"],
    ),
    learn: learn(
      "Google Cloud Skills Boost",
      "Google Cloud",
      "https://www.cloudskillsboost.google/",
      "Labs in real projects, including generative AI paths.",
      "free-to-learn",
    ),
  },
  azure: {
    ai: ai(
      "Build with Azure AI Foundry",
      "Deploy and call models inside Azure, with the identity and networking you already know.",
      "https://learn.microsoft.com/en-us/azure/ai-foundry/",
      "Microsoft",
    ),
    cert: cert(
      "Microsoft Certified: Azure AI Engineer Associate (AI-102)",
      "Microsoft",
      "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-engineer/",
      "Builds directly on Azure experience and adds AI services, the pairing this suggestion is about.",
      ["AI-102"],
      "free-to-learn",
    ),
  },
  kubernetes: {
    ai: ai(
      "Serve a model on Kubernetes",
      "Run an open model with GPU scheduling and autoscaling. Teams putting AI in production need people who can operate it.",
      "https://kserve.github.io/website/",
    ),
    cert: CKA,
    learn: learn(
      "Introduction to Kubernetes (LFS158)",
      "The Linux Foundation",
      "https://training.linuxfoundation.org/training/introduction-to-kubernetes/",
      "A free course to fill gaps before the CKA.",
    ),
  },
  docker: {
    ai: ai(
      "Package an open model in a container",
      "Run a local model behind an API in Docker, with health checks and resource limits. A small, concrete AI infrastructure project.",
      "https://docs.docker.com/get-started/",
    ),
    cert: cert(
      "Certified Kubernetes Application Developer (CKAD)",
      "The Linux Foundation and CNCF",
      "https://training.linuxfoundation.org/certification/certified-kubernetes-application-developer-ckad/",
      "The natural next step from containers: running them on Kubernetes.",
      ["CKAD"],
    ),
  },
  terraform: {
    ai: ai(
      "Let AI draft modules, and add policy checks",
      "Generate a first draft of infrastructure code, then guard it with plan reviews and policy checks. Show the checks, not just the speed.",
      "https://developer.hashicorp.com/terraform/tutorials",
    ),
    cert: cert(
      "HashiCorp Certified: Terraform Associate",
      "HashiCorp",
      "https://developer.hashicorp.com/certifications/infrastructure-automation",
      "The standard infrastructure-as-code credential.",
      ["Terraform Associate"],
    ),
  },
  linux: {
    cert: cert(
      "Linux Foundation Certified System Administrator (LFCS)",
      "The Linux Foundation",
      "https://training.linuxfoundation.org/certification/linux-foundation-certified-sysadmin-lfcs/",
      "A hands-on exam on a live system.",
      ["LFCS"],
    ),
  },
  security: { ai: OWASP_LLM, cert: SECURITY_PLUS },
  "cloud security": { ai: OWASP_LLM, cert: SECURITY_PLUS },
  appsec: { ai: OWASP_LLM, cert: SECURITY_PLUS },
  postgresql: {
    ai: ai(
      "Add vector search with pgvector",
      "Store embeddings next to your data and search by meaning. Retrieval for AI features often runs on Postgres.",
      "https://github.com/pgvector/pgvector",
    ),
  },
  figma: {
    ai: ai(
      "Prototype with Figma’s AI tools",
      "Turn a prompt or a frame into a working prototype, then refine it. Show how fast you got from idea to something users could try.",
      "https://www.figma.com/ai/",
      "Figma",
    ),
    cert: cert(
      "Google UX Design Professional Certificate",
      "Google on Coursera",
      "https://www.coursera.org/professional-certificates/google-ux-design",
      "A portfolio-based certificate, useful if your design work is self-taught.",
      ["Google UX"],
      "free-to-learn",
    ),
  },
  "ux research": {
    ai: ai(
      "Synthesize research with AI, and check every quote",
      "Let AI cluster notes and transcripts, then verify each theme against the source. Show the time saved and what AI got wrong.",
      "https://www.nngroup.com/topic/ai/",
    ),
    cert: cert(
      "UX Certification",
      "Nielsen Norman Group",
      "https://www.nngroup.com/ux-certification/",
      "Course-based credential from the best-known UX research firm.",
      ["NN/g", "UXC"],
    ),
  },
  "user research": {
    cert: cert(
      "UX Certification",
      "Nielsen Norman Group",
      "https://www.nngroup.com/ux-certification/",
      "Course-based credential from the best-known UX research firm.",
      ["NN/g", "UXC"],
    ),
  },
  accessibility: {
    ai: ai(
      "Audit AI-generated interfaces for accessibility",
      "AI tools produce a lot of inaccessible markup. Review one and write up what you fixed: few people can do this well.",
      "https://www.w3.org/WAI/ARIA/apg/",
    ),
    cert: cert(
      "Certified Professional in Accessibility Core Competencies (CPACC)",
      "IAAP",
      "https://www.accessibilityassociation.org/certification",
      "The main accessibility credential; often asked for in public sector and enterprise roles.",
      ["CPACC", "WAS"],
    ),
    learn: learn(
      "Digital Accessibility Foundations",
      "W3C Web Accessibility Initiative",
      "https://www.w3.org/WAI/courses/foundations-course/",
      "A free course from the group that writes the accessibility standards.",
    ),
  },
  "product management": {
    cert: cert(
      "Professional Scrum Product Owner I (PSPO I)",
      "Scrum.org",
      "https://www.scrum.org/assessments/professional-scrum-product-owner-certification",
      "A widely recognized product owner credential with no required course.",
      ["PSPO"],
    ),
  },
  "project management": {
    ai: PMI_CPMAI,
    cert: PMP,
    learn: learn(
      "Google Project Management Professional Certificate",
      "Google on Coursera",
      "https://www.coursera.org/professional-certificates/google-project-management",
      "Counts toward the education hours the PMP and CAPM require.",
      "free-to-learn",
    ),
  },
  salesforce: {
    ai: cert(
      "Salesforce Certified Agentforce Specialist",
      "Salesforce",
      "https://trailhead.salesforce.com/credentials/agentforcespecialist",
      "Builds AI agents on the Salesforce data you already work with.",
      ["Agentforce Specialist"],
      "free-to-learn",
    ),
    cert: cert(
      "Salesforce Certified Platform Administrator",
      "Salesforce",
      "https://trailhead.salesforce.com/credentials/administrator",
      "The base Salesforce credential most admin and ops roles ask for.",
      ["Salesforce Administrator", "Salesforce Admin"],
      "free-to-learn",
    ),
    learn: learn(
      "Trailhead",
      "Salesforce",
      "https://trailhead.salesforce.com/",
      "Free, hands-on Salesforce learning in practice orgs.",
    ),
  },
  "six sigma": {
    cert: cert(
      "Certified Six Sigma Green Belt",
      "ASQ",
      "https://www.asq.org/cert/six-sigma-green-belt",
      "An independent exam, unlike many training-company belts.",
      ["Green Belt", "CSSGB"],
    ),
  },
  forecasting: {
    ai: ai(
      "Compare an ML forecast with your current one",
      "Run a machine learning forecast next to the model you use now and report which was more accurate. A measured result makes a strong block.",
      "https://otexts.com/fpp3/",
    ),
    learn: learn(
      "Forecasting: Principles and Practice",
      "Rob J Hyndman and George Athanasopoulos",
      "https://otexts.com/fpp3/",
      "A free online textbook used in many forecasting teams.",
    ),
  },
  "customer success": {
    ai: ai(
      "Run an AI support or success pilot and measure it",
      "Try an AI agent on one queue or one renewal motion and report resolution rate, time saved and customer satisfaction before and after.",
      "https://www.deeplearning.ai/short-courses/",
    ),
  },
  "support operations": {
    ai: ai(
      "Run an AI support agent pilot and measure it",
      "Put an AI agent on one queue and report resolution rate and satisfaction against human handling. Most support teams are doing this now.",
      "https://www.deeplearning.ai/short-courses/",
    ),
  },
  hiring: {
    ai: ai(
      "Use AI for structured interviews, and check it for bias",
      "Draft scorecards and question banks with AI, then review them for fairness. Show what you changed and why.",
      "https://www.shrm.org/topics-tools/topics/technology",
    ),
    cert: cert(
      "SHRM Certified Professional (SHRM-CP)",
      "SHRM",
      "https://www.shrm.org/credentials/certification",
      "The common HR credential, if hiring is heading toward a people-ops role.",
      ["SHRM-CP", "SHRM-SCP"],
    ),
  },
  coaching: {
    cert: cert(
      "ICF Associate Certified Coach (ACC)",
      "International Coaching Federation",
      "https://coachingfederation.org/credentialing/icf-credentials-overview/acc/",
      "The entry credential for coaching, with logged hours behind it.",
      ["ACC", "ICF"],
    ),
  },
  mentoring: {
    cert: cert(
      "ICF Associate Certified Coach (ACC)",
      "International Coaching Federation",
      "https://coachingfederation.org/credentialing/icf-credentials-overview/acc/",
      "Turns mentoring experience into a recognized coaching credential.",
      ["ACC", "ICF"],
    ),
  },
  "public speaking": {
    learn: learn(
      "Toastmasters",
      "Toastmasters International",
      "https://www.toastmasters.org/",
      "Regular practice with feedback, and a club role is something you can add as a block.",
      "paid",
    ),
  },
};

// --- Per skill type, for skills the catalog doesn't name ------------------------------------

const BY_TYPE: Record<SkillType, Entry> = {
  code: {
    ai: ai(
      "Make AI coding assistants part of how you work",
      "Use an assistant for tests, refactors and code review, and measure what changed: review time, bugs, lead time. Employers now ask how you use these tools.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "GitHub Copilot certification",
      "GitHub",
      "https://learn.microsoft.com/en-us/credentials/certifications/github-copilot/",
      "Shows you can use an AI coding assistant well, including its limits.",
      ["GH-300", "GitHub Copilot"],
      "free-to-learn",
    ),
    learn: learn(
      "CS50’s Introduction to Artificial Intelligence with Python",
      "Harvard University",
      "https://cs50.harvard.edu/ai/",
      "A free way to understand what the AI tools you use are doing underneath.",
    ),
  },
  data: {
    ai: ai(
      "Add an AI step to a pipeline or analysis",
      "Use a model to classify, extract or summarize text that used to be left out of your data, and show what new question it let you answer.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "AWS Certified AI Practitioner",
      "Amazon Web Services",
      "https://aws.amazon.com/certification/certified-ai-practitioner/",
      "A foundational AI credential that fits next to data experience.",
      ["AIF-C01", "AI Practitioner"],
    ),
    learn: DLAI_SHORT,
  },
  cloud: {
    ai: ai(
      "Run AI workloads with the controls you know",
      "Teams putting models into production need cost, access and monitoring controls. Set them up for one AI service and write down the result.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: cert(
      "AWS Certified AI Practitioner",
      "Amazon Web Services",
      "https://aws.amazon.com/certification/certified-ai-practitioner/",
      "A short AI exam that pairs well with cloud experience.",
      ["AIF-C01", "AI Practitioner"],
    ),
    learn: learn(
      "Introduction to Kubernetes (LFS158)",
      "The Linux Foundation",
      "https://training.linuxfoundation.org/training/introduction-to-kubernetes/",
      "Most AI infrastructure runs on Kubernetes; this free course covers the basics.",
    ),
  },
  design: {
    ai: ai(
      "Design for AI features",
      "Work through how an AI feature explains itself, shows uncertainty and recovers from mistakes. Product teams hiring designers ask for this.",
      "https://pair.withgoogle.com/guidebook/",
      "Google PAIR",
    ),
    cert: cert(
      "Google UX Design Professional Certificate",
      "Google on Coursera",
      "https://www.coursera.org/professional-certificates/google-ux-design",
      "A portfolio-based certificate, useful if your design work is self-taught.",
      ["Google UX"],
      "free-to-learn",
    ),
    learn: learn(
      "Digital Accessibility Foundations",
      "W3C Web Accessibility Initiative",
      "https://www.w3.org/WAI/courses/foundations-course/",
      "Accessibility sets a designer apart and this course is free.",
    ),
  },
  product: {
    ai: ai(
      "Prototype with AI before writing the spec",
      "Build a clickable or working prototype with AI tools and test it with users first. Show how it changed the plan.",
      "https://pair.withgoogle.com/guidebook/",
    ),
    cert: cert(
      "AI Product Management Specialization",
      "Duke University on Coursera",
      "https://www.coursera.org/specializations/ai-product-management-duke",
      "How to scope, ship and measure products built on machine learning.",
      ["AI Product Management"],
      "free-to-learn",
    ),
    learn: AI_FOR_EVERYONE,
  },
  people: {
    ai: ai(
      "Use AI for preparation, keep people work human",
      "Draft agendas, summarize feedback themes and prepare reviews with AI, and say how you keep judgment and confidentiality with people.",
      "https://www.coursera.org/learn/generative-ai-for-everyone",
    ),
    learn: learn(
      "Generative AI for Everyone",
      "DeepLearning.AI on Coursera",
      "https://www.coursera.org/learn/generative-ai-for-everyone",
      "A short course for leading teams that are starting to use AI.",
      "free-to-learn",
    ),
  },
  ops: {
    ai: ai(
      "Automate one process step with AI and measure it",
      "Pick a repeated step (triage, routing, summaries) and automate it. Report cycle time or error rate before and after.",
      "https://www.deeplearning.ai/short-courses/",
    ),
    cert: PMI_CPMAI,
    learn: learn(
      "Google Project Management Professional Certificate",
      "Google on Coursera",
      "https://www.coursera.org/professional-certificates/google-project-management",
      "Structure for the projects ops work turns into, and a step toward the PMP.",
      "free-to-learn",
    ),
  },
  craft: {
    ai: ai(
      "Show where AI already saves you time",
      "Name one task where you use AI and what it changed, with a number if you have one. Employers in every field now ask.",
      "https://www.coursera.org/learn/generative-ai-for-everyone",
    ),
    learn: AI_FOR_EVERYONE,
  },
};

// --- Plan ------------------------------------------------------------------------------------

export interface GrowthSkill {
  /** The person's own spelling. */
  name: string;
  /** skillKey() form, also the search term for open jobs. */
  key: string;
  type: SkillType;
  /** Blocks that used this skill. */
  uses: number;
  ideas: (GrowthIdea & { onProfile: boolean })[];
}

/** Skills shown at most; the ones used in the most blocks come first. */
export const MAX_GROWTH_SKILLS = 6;

const wholeWord = (term: string) =>
  new RegExp(
    `(?<![A-Za-z0-9])${term.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")}(?![A-Za-z0-9])`,
    "i",
  );

/** True when a block title or org names the idea ("AWS Certified Solutions Architect", "CKA"). */
function onProfile(idea: GrowthIdea, blocks: ProfileBlock[]): boolean {
  const names = [idea.title, ...(idea.knownAs ?? [])].map(wholeWord);
  return blocks.some((b) => names.some((re) => re.test(`${b.title} ${b.org ?? ""}`)));
}

/**
 * Up to three ideas for each of the person's top skills: one per kind, from the skill's own entry
 * first and its type's entry otherwise. An idea already shown for an earlier skill isn't repeated,
 * and a skill left with nothing new is dropped.
 */
export function growthPlan(blocks: ProfileBlock[], max = MAX_GROWTH_SKILLS): GrowthSkill[] {
  const shown = new Set<string>();
  const out: GrowthSkill[] = [];
  for (const s of skillStats(blocks)) {
    if (out.length >= max) break;
    const key = skillKey(s.name);
    const type = skillType(key);
    const own = CATALOG[key] ?? {};
    const fallback = BY_TYPE[type];
    const ideas: GrowthSkill["ideas"] = [];
    for (const kind of GROWTH_KINDS) {
      const idea = own[kind] ?? fallback[kind];
      if (!idea || shown.has(idea.url + idea.title)) continue;
      shown.add(idea.url + idea.title);
      ideas.push({ ...idea, kind, onProfile: onProfile(idea, blocks) });
    }
    // Only skills with at least one idea of their own, or new fallback advice, are worth a row.
    if (ideas.length) out.push({ name: s.name, key, type, uses: s.uses, ideas });
  }
  return out;
}

/** Search terms that mark a listing as asking for AI tools (counted next to each skill). */
export const AI_TERMS = ["llm", "generative ai", "ai agents", "prompt engineering", "ai tools"];

/** Every catalog entry, for tests and link checks. */
export function allGrowthIdeas(): GrowthIdea[] {
  const all = [...Object.values(CATALOG), ...Object.values(BY_TYPE)].flatMap((e) =>
    GROWTH_KINDS.map((k) => e[k]).filter((x): x is GrowthIdea => !!x),
  );
  return [...new Map(all.map((i) => [i.url + i.title, i])).values()];
}
