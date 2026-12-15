"use server";

import {
  addTeamManager,
  can,
  createNeed,
  deleteForecast,
  deleteTeam,
  getNeed,
  importBudget,
  linkRole,
  NEED_STATUS_LABEL,
  planningAccess,
  proposeNeedFromForecast,
  removeTeamManager,
  saveForecast,
  saveTeam,
  setBudgetLine,
  stepNeed,
  updateNeed,
  whoActsNext,
  type ForecastInput,
  type NeedInput,
  type NeedStatus,
  type PlanningAccess,
  type StepAction,
} from "@samepath/planning";
import { track } from "@samepath/ops";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireCompanyFeature } from "@/lib/billing";
import { db } from "@/lib/db";
import { tell } from "@/lib/notify";
import { requireUserId } from "@/lib/session";

const text = (f: FormData, k: string) => String(f.get(k) ?? "");
const enc = encodeURIComponent;

/** The planning access of the signed-in user on the company named in the form. */
async function planner(formData: FormData, next: string): Promise<PlanningAccess> {
  const userId = await requireUserId(next);
  const access = await planningAccess(db(), userId, text(formData, "companyId"));
  if (!access) redirect("/employers/claim");
  await requireCompanyFeature(access.companyId, "planning", next);
  return access;
}

const NEED_FIELDS = [
  "teamId",
  "title",
  "roleFamily",
  "level",
  "skills",
  "fte",
  "neededBy",
  "location",
  "remoteType",
  "closeWith",
  "salaryMin",
  "salaryMax",
  "reason",
] as const;

/** Form values; the planning package validates every field. */
const needInput = (formData: FormData) =>
  Object.fromEntries(NEED_FIELDS.map((k) => [k, text(formData, k)])) as unknown as NeedInput &
    Record<(typeof NEED_FIELDS)[number], string>;

/** Tell the people who act next on a need. Never blocks the action. */
function tellNext(access: PlanningAccess, needId: string) {
  after(async () => {
    const need = await getNeed(db(), { ...access, role: "owner" }, needId);
    if (!need) return;
    const who = (await whoActsNext(db(), access.companyId, need)).filter(
      (u) => u !== access.userId,
    );
    const status = NEED_STATUS_LABEL[need.status as NeedStatus];
    for (const userId of who)
      await tell({
        userId,
        type: "staffing",
        title: `${need.title} (${need.teamName}) is waiting on you`,
        body: `${status}. ${String(need.fte)} FTE needed by ${need.neededBy}.`,
        url: `/employers/needs/${need.id}?company=${access.companyId}`,
        dedupeKey: `need:${need.id}:${need.status}`,
      });
  });
}

export async function createNeedAction(formData: FormData) {
  const access = await planner(formData, "/employers/needs/new");
  const input = needInput(formData);
  const result = await createNeed(db(), access, input);
  if (!result.ok) {
    const keep = new URLSearchParams({ company: access.companyId, error: result.message });
    keep.set("field", result.field);
    for (const [k, v] of Object.entries(input)) if (v && k !== "reason") keep.set(k, v);
    redirect(`/employers/needs/new?${keep.toString()}`);
  }
  tellNext(access, result.id);
  after(() => track("need_created", { userId: access.userId, companyId: access.companyId }));
  redirect(`/employers/needs/${result.id}?company=${access.companyId}&done=created`);
}

export async function updateNeedAction(formData: FormData) {
  const access = await planner(formData, "/employers/needs");
  const id = text(formData, "needId");
  const result = await updateNeed(db(), access, id, needInput(formData), text(formData, "note"));
  const back = `/employers/needs/${enc(id)}?company=${access.companyId}`;
  if (!result.ok)
    redirect(`${back}&edit=1&error=${enc(result.message)}&field=${enc(result.field)}#edit`);
  redirect(`${back}&done=edited`);
}

const STEP_DONE: Record<StepAction, string> = {
  confirm: "confirmed",
  fund: "funded",
  defer: "deferred",
  vet: "vetted",
  withdraw: "withdrawn",
  fill: "filled",
  reopen: "reopened",
};

export async function stepNeedAction(formData: FormData) {
  const access = await planner(formData, "/employers/needs");
  const id = text(formData, "needId");
  const action = text(formData, "action") as StepAction;
  const back = `/employers/needs/${enc(id)}?company=${access.companyId}`;
  if (!(action in STEP_DONE)) redirect(back);
  const result = await stepNeed(db(), access, id, action, {
    note: text(formData, "note"),
    budgetLineId: text(formData, "budgetLineId") || null,
  });
  if (!result.ok) redirect(`${back}&error=${enc(result.message)}#next`);
  tellNext(access, id);
  after(() => track("need_step", { userId: access.userId, companyId: access.companyId, action }));
  const from = text(formData, "from");
  if (from === "queue")
    redirect(`/employers/budget?company=${access.companyId}&done=${STEP_DONE[action]}#queue`);
  redirect(`${back}&done=${STEP_DONE[action]}`);
}

export async function linkRoleAction(formData: FormData) {
  const access = await planner(formData, "/employers/needs");
  const id = text(formData, "needId");
  const result = await linkRole(db(), access, id, text(formData, "jobId"));
  const back = `/employers/needs/${enc(id)}?company=${access.companyId}`;
  if (!result.ok) redirect(`${back}&error=${enc(result.message)}#next`);
  redirect(`${back}&done=linked`);
}

// --- Teams ------------------------------------------------------------------------------------

const teamInput = (f: FormData) => ({
  name: text(f, "name"),
  costCenter: text(f, "costCenter"),
  location: text(f, "location"),
  headcount: text(f, "headcount") || "0",
});

export async function saveTeamAction(formData: FormData) {
  const access = await planner(formData, "/employers/teams");
  const back = `/employers/teams?company=${access.companyId}`;
  if (!can.manageTeams(access)) redirect(back);
  const teamId = text(formData, "teamId") || undefined;
  const result = await saveTeam(db(), access.companyId, teamInput(formData), teamId);
  if (!result.ok)
    redirect(
      `${back}&error=${enc(result.message)}&field=${enc(result.field)}${teamId ? `&team=${teamId}` : ""}#${teamId ? `team-${teamId}` : "add"}`,
    );
  const managerId = text(formData, "managerId");
  if (!teamId && managerId) await addTeamManager(db(), access.companyId, result.id, managerId);
  redirect(`${back}&done=${teamId ? "saved" : "added"}#team-${result.id}`);
}

export async function deleteTeamAction(formData: FormData) {
  const access = await planner(formData, "/employers/teams");
  const back = `/employers/teams?company=${access.companyId}`;
  if (!can.manageTeams(access)) redirect(back);
  const ok = await deleteTeam(db(), access.companyId, text(formData, "teamId"));
  redirect(
    ok
      ? `${back}&done=deleted`
      : `${back}&error=${enc("Teams with needs on record are kept, so history stays whole.")}`,
  );
}

export async function teamManagerAction(formData: FormData) {
  const access = await planner(formData, "/employers/teams");
  const back = `/employers/teams?company=${access.companyId}`;
  if (!can.manageTeams(access)) redirect(back);
  const teamId = text(formData, "teamId");
  const userId = text(formData, "userId");
  const ok =
    text(formData, "op") === "remove"
      ? await removeTeamManager(db(), access.companyId, teamId, userId)
      : await addTeamManager(db(), access.companyId, teamId, userId);
  redirect(ok ? `${back}&done=managers#team-${teamId}` : back);
}

// --- Budget -----------------------------------------------------------------------------------

export async function importBudgetAction(formData: FormData) {
  const access = await planner(formData, "/employers/budget");
  const back = `/employers/budget?company=${access.companyId}`;
  if (!can.budget(access)) redirect(`/employers/needs?company=${access.companyId}`);
  const file = formData.get("file");
  let csv = text(formData, "csv");
  if (file instanceof File && file.size) {
    if (file.size > 1_000_000) redirect(`${back}&error=${enc("Keep the file under 1 MB.")}#import`);
    csv = await file.text();
  }
  if (!csv.trim()) redirect(`${back}&error=${enc("Choose a CSV file or paste rows.")}#import`);
  const { saved, errors } = await importBudget(db(), access.companyId, csv);
  const q = new URLSearchParams({
    company: access.companyId,
    done: "imported",
    saved: String(saved),
  });
  if (errors.length) q.set("problems", errors.slice(0, 5).join("\n"));
  redirect(`/employers/budget?${q.toString()}#import`);
}

export async function budgetLineAction(formData: FormData) {
  const access = await planner(formData, "/employers/budget");
  const back = `/employers/budget?company=${access.companyId}`;
  if (!can.budget(access)) redirect(`/employers/needs?company=${access.companyId}`);
  const id = await setBudgetLine(db(), access.companyId, {
    teamId: text(formData, "teamId"),
    month: text(formData, "month"),
    fundedFte: Number(text(formData, "fundedFte")),
    costPerFte: Math.round(Number(text(formData, "costPerFte").replace(/[$,]/g, ""))),
  });
  const ok =
    id &&
    Number.isFinite(Number(text(formData, "fundedFte"))) &&
    Number(text(formData, "fundedFte")) >= 0;
  redirect(
    ok
      ? `${back}&done=line#grid`
      : `${back}&error=${enc("Pick a team and month, and enter FTE and cost as numbers.")}#line`,
  );
}

// --- Forecasts --------------------------------------------------------------------------------

const FORECAST_FIELDS = [
  "teamId",
  "name",
  "workType",
  "driver",
  "roleFamily",
  "hoursPerUnit",
  "shrinkage",
  "paidHours",
  "periods",
] as const;

export async function saveForecastAction(formData: FormData) {
  const access = await planner(formData, "/employers/forecasts");
  const input = Object.fromEntries(
    FORECAST_FIELDS.map((k) => [k, text(formData, k)]),
  ) as unknown as ForecastInput & Record<(typeof FORECAST_FIELDS)[number], string>;
  const id = text(formData, "forecastId") || undefined;
  const result = await saveForecast(db(), access, input, id);
  const base = id ? `/employers/forecasts/${enc(id)}` : "/employers/forecasts/new";
  if (!result.ok) {
    const keep = new URLSearchParams({
      company: access.companyId,
      error: result.message,
      field: result.field,
    });
    for (const [k, v] of Object.entries(input)) if (v) keep.set(k, v);
    redirect(`${base}?${keep.toString()}`);
  }
  redirect(`/employers/forecasts/${result.id}?company=${access.companyId}&done=saved`);
}

export async function deleteForecastAction(formData: FormData) {
  const access = await planner(formData, "/employers/forecasts");
  await deleteForecast(db(), access, text(formData, "forecastId"));
  redirect(`/employers/forecasts?company=${access.companyId}&done=deleted`);
}

export async function proposeNeedAction(formData: FormData) {
  const access = await planner(formData, "/employers/forecasts");
  const id = text(formData, "forecastId");
  const result = await proposeNeedFromForecast(db(), access, id);
  if (!result.ok)
    redirect(
      `/employers/forecasts/${enc(id)}?company=${access.companyId}&error=${enc(result.message)}`,
    );
  tellNext(access, result.id);
  redirect(`/employers/needs/${result.id}?company=${access.companyId}&done=proposed`);
}
