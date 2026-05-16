import {
  loadReferenceData,
  loadSheetData,
  requireGoogleSignIn,
  saveReferenceData,
  saveSheetData,
  uploadCsvExport
} from "./firebaseClient.js";

const SHEET_STORAGE_KEY = "crew-weekly-time-sheet-v5";
const OLD_SHEET_STORAGE_KEY = "crew-weekly-time-sheet-v4";
const REFERENCE_STORAGE_KEY = "crew-time-sheet-reference-v1";
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const activityLabels = {
  worked: "Hours worked",
  drive: "Drive time"
};

const state = {
  weekStart: "",
  weekEnd: "",
  weekNumber: "",
  submittedByCrewMemberId: "",
  submittedByName: "",
  workers: []
};

const reference = {
  jobs: [],
  laborCodes: [],
  crewMembers: []
};

let currentUser = null;

const els = {
  weekStart: document.querySelector("#week-start"),
  weekEnd: document.querySelector("#week-end"),
  weekNumber: document.querySelector("#week-number"),
  weekNumberHeading: document.querySelector("#week-number-heading"),
  submittedBy: document.querySelector("#submitted-by"),
  crewBody: document.querySelector("#crew-body"),
  workerCellTemplate: document.querySelector("#worker-cell-template"),
  activityRowTemplate: document.querySelector("#activity-row-template"),
  addSheetWorker: document.querySelector("#add-sheet-worker"),
  openSetup: document.querySelector("#open-setup"),
  viewOutput: document.querySelector("#view-output"),
  exportCsv: document.querySelector("#export-csv"),
  printSheet: document.querySelector("#print-sheet"),
  clearSheet: document.querySelector("#clear-sheet"),
  crewCount: document.querySelector("#crew-count"),
  workedHours: document.querySelector("#worked-hours"),
  driveHours: document.querySelector("#drive-hours"),
  totalHours: document.querySelector("#total-hours"),
  overtimeHours: document.querySelector("#overtime-hours"),
  subpayTotal: document.querySelector("#subpay-total"),
  grandTotal: document.querySelector("#grand-total"),
  formattedBody: document.querySelector("#formatted-body")
};

function createActivity() {
  return {
    id: crypto.randomUUID(),
    type: "worked",
    jobNumber: "",
    laborCode: "",
    subpay: "",
    hours: Array(7).fill("")
  };
}

function createWorker(crewMember = {}) {
  return {
    id: crypto.randomUUID(),
    crewMemberId: crewMember.id || "",
    name: crewMemberName(crewMember),
    role: crewMember.role || "",
    activities: [createActivity()]
  };
}

function formatHours(value) {
  return Number(value || 0).toFixed(2);
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString(undefined, {
    style: "currency",
    currency: "USD"
  });
}

function normalizeHour(value) {
  if (value === "") {
    return "";
  }

  const number = Number(value);
  if (Number.isNaN(number) || number < 0) {
    return "";
  }

  return Math.min(number, 24).toString();
}

function normalizeMoney(value) {
  if (value === "") {
    return "";
  }

  const number = Number(value);
  if (Number.isNaN(number) || number < 0) {
    return "";
  }

  return number.toString();
}

function weekStartForToday() {
  const date = new Date();
  const day = date.getDay();
  const distanceFromMonday = day === 0 ? 6 : day - 1;
  date.setDate(date.getDate() - distanceFromMonday);
  return dateToInputValue(date);
}

function dateFromInput(value) {
  return new Date(`${value}T12:00:00`);
}

function dateToInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mondayForDate(date) {
  const day = date.getDay();
  const distanceFromMonday = day === 0 ? 6 : day - 1;
  const monday = new Date(date);
  monday.setDate(date.getDate() - distanceFromMonday);
  return monday;
}

function isMonday(value) {
  return Boolean(value) && dateFromInput(value).getDay() === 1;
}

function isSunday(value) {
  return Boolean(value) && dateFromInput(value).getDay() === 0;
}

function updateWeekDateValidity() {
  els.weekStart.setCustomValidity(isMonday(els.weekStart.value) ? "" : "Week starting must be a Monday.");
  els.weekEnd.setCustomValidity(isSunday(els.weekEnd.value) ? "" : "Week ending must be a Sunday.");
}

function addDaysToInput(dateString, days) {
  const date = dateFromInput(dateString);
  date.setDate(date.getDate() + days);
  return dateToInputValue(date);
}

function weekNumberForStart(dateString) {
  const start = dateFromInput(dateString);
  const firstDayOfYear = new Date(start.getFullYear(), 0, 1, 12);
  const firstWeekMonday = mondayForDate(firstDayOfYear);
  const week = Math.floor((start - firstWeekMonday) / 604800000) + 1;
  return Math.min(52, Math.max(1, week)).toString();
}

function setWeekFromStart(value) {
  if (!value) {
    state.weekStart = "";
    state.weekEnd = "";
    state.weekNumber = "";
    return;
  }

  const weekStart = mondayForDate(dateFromInput(value));
  state.weekStart = dateToInputValue(weekStart);
  state.weekEnd = addDaysToInput(state.weekStart, 6);
  state.weekNumber = weekNumberForStart(state.weekStart);
}

function setWeekFromEnd(value) {
  if (!value) {
    state.weekStart = "";
    state.weekEnd = "";
    state.weekNumber = "";
    return;
  }

  const selected = dateFromInput(value);
  const weekStart = mondayForDate(selected);
  state.weekStart = dateToInputValue(weekStart);
  state.weekEnd = addDaysToInput(state.weekStart, 6);
  state.weekNumber = weekNumberForStart(state.weekStart);
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function normalizeJob(job) {
  return {
    id: job.id || crypto.randomUUID(),
    number: job.number || job.jobNumber || "",
    keywords: job.keywords || job.description || ""
  };
}

function normalizeLaborCode(laborCode) {
  return {
    id: laborCode.id || crypto.randomUUID(),
    code: laborCode.code || laborCode.number || laborCode.laborCode || "",
    keywords: laborCode.keywords || laborCode.description || ""
  };
}

function normalizeCrewMember(crewMember) {
  const nameParts = (crewMember.name || "").trim().split(/\s+/);
  const firstName = crewMember.firstName || nameParts[0] || "";
  const lastName = crewMember.lastName || nameParts.slice(1).join(" ") || "";
  const name = `${firstName} ${lastName}`.trim() || crewMember.name || "";

  return {
    id: crewMember.id || crypto.randomUUID(),
    firstName,
    lastName,
    name,
    role: crewMember.role || "",
    email: crewMember.email || "",
    cell: crewMember.cell || crewMember.cellPhone || crewMember.phone || ""
  };
}

function crewMemberName(member = {}) {
  return `${member.firstName || ""} ${member.lastName || ""}`.trim() || member.name || "";
}

function currentUserDisplayName() {
  return currentUser?.displayName || currentUser?.email || "";
}

function normalizeWorker(worker) {
  const normalized = {
    id: worker.id || crypto.randomUUID(),
    crewMemberId: worker.crewMemberId || "",
    name: worker.name || "",
    role: worker.role || "",
    activities: []
  };

  if (Array.isArray(worker.activities)) {
    normalized.activities = worker.activities.map((activity) => ({
      id: activity.id || crypto.randomUUID(),
      type: activity.type === "drive" ? "drive" : "worked",
      jobNumber: activity.jobNumber || activity.jobSearch || "",
      laborCode: activity.laborCode || "",
      subpay: activity.subpay || "",
      hours: Array.from({ length: 7 }, (_, index) => activity.hours?.[index] || "")
    }));
  } else if (Array.isArray(worker.hours)) {
    normalized.activities = [{
      ...createActivity(),
      hours: Array.from({ length: 7 }, (_, index) => worker.hours[index] || "")
    }];
  }

  if (normalized.activities.length === 0) {
    normalized.activities.push(createActivity());
  }

  return normalized;
}

function save() {
  localStorage.setItem(SHEET_STORAGE_KEY, JSON.stringify(state));
  if (currentUser) {
    saveSheetData(currentUser.uid, state).catch((error) => {
      console.warn("Unable to save time sheet to Firestore", error);
    });
  }
}

function saveReference() {
  localStorage.setItem(REFERENCE_STORAGE_KEY, JSON.stringify(reference));
  if (currentUser) {
    saveReferenceData(currentUser.uid, reference).catch((error) => {
      console.warn("Unable to save reference data to Firestore", error);
    });
  }
}

function applyReferenceData(data) {
  reference.jobs = Array.isArray(data?.jobs) ? data.jobs.map(normalizeJob) : [];
  reference.laborCodes = Array.isArray(data?.laborCodes)
    ? data.laborCodes.map(normalizeLaborCode)
    : [];
  reference.crewMembers = Array.isArray(data?.crewMembers)
    ? data.crewMembers.map(normalizeCrewMember)
    : [];
}

function populateSubmittedBySelect() {
  els.submittedBy.replaceChildren();
  const selectedMember = reference.crewMembers.find((member) => member.id === state.submittedByCrewMemberId);
  if (selectedMember) {
    state.submittedByName = crewMemberName(selectedMember);
  }

  const emptyOption = document.createElement("option");
  emptyOption.value = "";
  emptyOption.textContent = reference.crewMembers.length ? "Select crew member" : "Add crew members in setup";
  els.submittedBy.appendChild(emptyOption);

  reference.crewMembers.forEach((member) => {
    const option = document.createElement("option");
    option.value = member.id;
    const name = crewMemberName(member);
    option.textContent = member.role ? `${name} - ${member.role}` : name;
    els.submittedBy.appendChild(option);
  });

  if (
    state.submittedByCrewMemberId
    && !reference.crewMembers.some((member) => member.id === state.submittedByCrewMemberId)
  ) {
    const missingOption = document.createElement("option");
    missingOption.value = state.submittedByCrewMemberId;
    missingOption.textContent = state.submittedByName || "Saved crew member";
    els.submittedBy.appendChild(missingOption);
  }

  if (!state.submittedByCrewMemberId && state.submittedByName) {
    const currentUserOption = document.createElement("option");
    currentUserOption.value = "current-user";
    currentUserOption.textContent = state.submittedByName;
    els.submittedBy.appendChild(currentUserOption);
    els.submittedBy.value = currentUserOption.value;
    return;
  }

  els.submittedBy.value = state.submittedByCrewMemberId || "";
}

function defaultSubmittedByFromCurrentUser() {
  if (state.submittedByCrewMemberId || !currentUser?.email) {
    return false;
  }

  const email = currentUser.email.toLowerCase();
  const matchingMember = reference.crewMembers.find((member) => member.email?.toLowerCase() === email);
  if (matchingMember) {
    state.submittedByCrewMemberId = matchingMember.id;
    state.submittedByName = crewMemberName(matchingMember);
    return true;
  }

  if (!state.submittedByName) {
    state.submittedByName = currentUserDisplayName();
    return Boolean(state.submittedByName);
  }

  return false;
}

async function loadReference() {
  if (currentUser) {
    try {
      const cloudReference = await loadReferenceData(currentUser.uid);
      if (cloudReference) {
        applyReferenceData(cloudReference);
        localStorage.setItem(REFERENCE_STORAGE_KEY, JSON.stringify(reference));
        return;
      }
    } catch (error) {
      console.warn("Unable to load reference data from Firestore", error);
    }
  }

  const saved = localStorage.getItem(REFERENCE_STORAGE_KEY);
  if (saved) {
    try {
      applyReferenceData(JSON.parse(saved));
      if (currentUser) {
        await saveReferenceData(currentUser.uid, reference);
      }
      return;
    } catch {
      applyReferenceData({});
    }
  }

  const oldSaved = localStorage.getItem(OLD_SHEET_STORAGE_KEY);
  if (!oldSaved) {
    return;
  }

  try {
    const parsed = JSON.parse(oldSaved);
    applyReferenceData({
      jobs: parsed.jobs,
      laborCodes: parsed.laborCodes,
      crewMembers: Array.isArray(parsed.workers)
        ? parsed.workers
          .filter((worker) => worker.name || worker.role)
          .map((worker) => normalizeCrewMember(worker))
        : []
    });
    localStorage.setItem(REFERENCE_STORAGE_KEY, JSON.stringify(reference));
    if (currentUser) {
      await saveReferenceData(currentUser.uid, reference);
    }
  } catch {
    applyReferenceData({});
  }
}

function applySheetData(data) {
  setWeekFromStart(data?.weekStart || weekStartForToday());
  if (data?.weekEnd && !data?.weekStart) {
    setWeekFromEnd(data.weekEnd);
  }
  if (data?.weekEnd && data?.weekStart) {
    state.weekEnd = data.weekEnd;
  }
  state.weekNumber = data?.weekNumber || weekNumberForStart(state.weekStart);
  state.submittedByCrewMemberId = data?.submittedByCrewMemberId || "";
  state.submittedByName = data?.submittedByName || "";
  state.workers = Array.isArray(data?.workers) ? data.workers.map(normalizeWorker) : [];
}

async function load() {
  if (currentUser) {
    try {
      const cloudSheet = await loadSheetData(currentUser.uid);
      if (cloudSheet) {
        applySheetData(cloudSheet);
        localStorage.setItem(SHEET_STORAGE_KEY, JSON.stringify(state));
        if (state.workers.length === 0) {
          state.workers.push(createWorker());
        }
        return;
      }
    } catch (error) {
      console.warn("Unable to load time sheet from Firestore", error);
    }
  }

  const saved = localStorage.getItem(SHEET_STORAGE_KEY) || localStorage.getItem(OLD_SHEET_STORAGE_KEY);
  if (!saved) {
    setWeekFromStart(weekStartForToday());
    state.workers = [createWorker(), createWorker(), createWorker()];
    save();
    return;
  }

  try {
    applySheetData(JSON.parse(saved));
    if (currentUser) {
      await saveSheetData(currentUser.uid, state);
    }
  } catch {
    setWeekFromStart(weekStartForToday());
    state.workers = [createWorker()];
  }

  if (state.workers.length === 0) {
    state.workers.push(createWorker());
  }
}

function handleSetupReturn() {
  const params = new URLSearchParams(window.location.search);
  const addWorkerId = params.get("addWorker");
  if (!addWorkerId) {
    return;
  }

  const crewMember = reference.crewMembers.find((member) => member.id === addWorkerId);
  if (crewMember) {
    state.workers.push(createWorker(crewMember));
    save();
  }

  window.history.replaceState({}, "", window.location.pathname);
}

function renderDayHeaders() {
  document.querySelectorAll("thead th[data-day]").forEach((heading) => {
    const index = Number(heading.dataset.day);
    const dateLabel = state.weekStart ? addDays(state.weekStart, index) : dayNames[index];
    heading.textContent = `${dayNames[index]} ${dateLabel}`;
  });

  document.querySelectorAll("thead th[data-output-day]").forEach((heading) => {
    const index = Number(heading.dataset.outputDay);
    const dateLabel = state.weekStart ? addDays(state.weekStart, index) : dayNames[index];
    heading.textContent = `${dayNames[index]} ${dateLabel}`;
  });
}

function jobMatches(job, query) {
  const cleanedQuery = query.trim().toLowerCase();
  if (!cleanedQuery) {
    return true;
  }

  return `${job.number} ${job.keywords}`.toLowerCase().includes(cleanedQuery);
}

function filteredJobs(query) {
  return reference.jobs.filter((job) => jobMatches(job, query));
}

function laborCodeMatches(laborCode, query) {
  const cleanedQuery = query.trim().toLowerCase();
  if (!cleanedQuery) {
    return true;
  }

  return `${laborCode.code} ${laborCode.keywords}`.toLowerCase().includes(cleanedQuery);
}

function filteredLaborCodes(query) {
  return reference.laborCodes.filter((laborCode) => laborCodeMatches(laborCode, query));
}

function exactJobNumber(value) {
  const query = value.trim().toLowerCase();
  return reference.jobs.find((job) => job.number.toLowerCase() === query);
}

function exactLaborCode(value) {
  const query = value.trim().toLowerCase();
  return reference.laborCodes.find((laborCode) => laborCode.code.toLowerCase() === query);
}

function resolveJobNumber(value, currentValue) {
  const cleaned = value.trim();
  if (!cleaned) {
    return "";
  }

  const exactMatch = exactJobNumber(cleaned);
  if (exactMatch) {
    return exactMatch.number;
  }

  return reference.jobs.length === 0 ? cleaned : currentValue;
}

function resolveLaborCode(value, currentValue) {
  const cleaned = value.trim();
  if (!cleaned) {
    return "";
  }

  const exactMatch = exactLaborCode(cleaned);
  if (exactMatch) {
    return exactMatch.code;
  }

  return reference.laborCodes.length === 0 ? cleaned : currentValue;
}

function renderJobSuggestions(row) {
  const input = row.querySelector(".job-number");
  const panel = row.querySelector(".job-suggestions");
  const matches = filteredJobs(input.value).slice(0, 8);

  panel.replaceChildren();
  if (matches.length === 0) {
    panel.hidden = true;
    return;
  }

  matches.forEach((job) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "job-suggestion";
    button.dataset.jobNumber = job.number;
    button.innerHTML = `
      <strong>${escapeHtml(job.number)}</strong>
      <span>${escapeHtml(job.keywords || "No keywords")}</span>
    `;
    panel.appendChild(button);
  });

  panel.hidden = false;
}

function hideJobSuggestions(row) {
  row.querySelector(".job-suggestions").hidden = true;
}

function renderLaborSuggestions(row) {
  const input = row.querySelector(".labor-code");
  const panel = row.querySelector(".labor-suggestions");
  const matches = filteredLaborCodes(input.value).slice(0, 8);

  panel.replaceChildren();
  if (matches.length === 0) {
    panel.hidden = true;
    return;
  }

  matches.forEach((laborCode) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "labor-suggestion";
    button.dataset.laborCode = laborCode.code;
    button.innerHTML = `
      <strong>${escapeHtml(laborCode.code)}</strong>
      <span>${escapeHtml(laborCode.keywords || "No keywords")}</span>
    `;
    panel.appendChild(button);
  });

  panel.hidden = false;
}

function hideLaborSuggestions(row) {
  row.querySelector(".labor-suggestions").hidden = true;
}

function commitJobSuggestion(row, jobNumber) {
  const worker = findWorker(row.dataset.workerId);
  const activity = findActivity(worker, row.dataset.activityId);
  const input = row.querySelector(".job-number");

  if (!activity || !input) {
    return;
  }

  activity.jobNumber = jobNumber;
  input.value = jobNumber;
  hideJobSuggestions(row);
  save();
  renderFormattedOutput();
  calculate();
}

function commitLaborSuggestion(row, laborCode) {
  const worker = findWorker(row.dataset.workerId);
  const activity = findActivity(worker, row.dataset.activityId);
  const input = row.querySelector(".labor-code");

  if (!activity || !input) {
    return;
  }

  activity.laborCode = laborCode;
  input.value = laborCode;
  hideLaborSuggestions(row);
  save();
  renderFormattedOutput();
  calculate();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function populateWorkerSelect(select, worker) {
  select.replaceChildren();

  const emptyOption = document.createElement("option");
  emptyOption.value = "";
  emptyOption.textContent = reference.crewMembers.length ? "Select worker" : "Add workers in setup";
  select.appendChild(emptyOption);

  reference.crewMembers.forEach((member) => {
    const option = document.createElement("option");
    option.value = member.id;
    const name = crewMemberName(member);
    option.textContent = member.role ? `${name} - ${member.role}` : name;
    select.appendChild(option);
  });

  if (worker.crewMemberId && !reference.crewMembers.some((member) => member.id === worker.crewMemberId)) {
    const missingOption = document.createElement("option");
    missingOption.value = worker.crewMemberId;
    missingOption.textContent = worker.role ? `${worker.name} - ${worker.role}` : worker.name;
    select.appendChild(missingOption);
  }

  if (!worker.crewMemberId && worker.name) {
    const manualOption = document.createElement("option");
    manualOption.value = `manual:${worker.id}`;
    manualOption.textContent = worker.role ? `${worker.name} - ${worker.role}` : worker.name;
    select.appendChild(manualOption);
    select.value = manualOption.value;
    return;
  }

  select.value = worker.crewMemberId || "";
}

function applyWorkerCells(row, worker, rowSpan) {
  const fragment = els.workerCellTemplate.content.cloneNode(true);
  const workerCell = fragment.querySelector(".worker-cell");
  const roleCell = fragment.querySelector(".role-cell");
  const workerSelect = fragment.querySelector(".worker-select");
  const roleInput = fragment.querySelector(".worker-role");

  workerCell.rowSpan = rowSpan;
  roleCell.rowSpan = rowSpan;
  populateWorkerSelect(workerSelect, worker);
  roleInput.value = worker.role;
  row.prepend(fragment);
}

function renderRows() {
  els.crewBody.replaceChildren();

  state.workers.forEach((worker) => {
    worker.activities.forEach((activity, index) => {
      const fragment = els.activityRowTemplate.content.cloneNode(true);
      const row = fragment.querySelector("tr");
      const activityType = fragment.querySelector(".activity-type");
      const jobNumber = fragment.querySelector(".job-number");
      const laborCode = fragment.querySelector(".labor-code");
      const subpay = fragment.querySelector(".subpay");
      const hourInputs = fragment.querySelectorAll(".hour-input");

      row.dataset.workerId = worker.id;
      row.dataset.activityId = activity.id;
      activityType.value = activity.type;
      jobNumber.value = activity.jobNumber;
      laborCode.value = activity.laborCode;
      subpay.value = activity.subpay;

      hourInputs.forEach((input, dayIndex) => {
        input.value = activity.hours[dayIndex] || "";
      });

      if (index === 0) {
        applyWorkerCells(row, worker, worker.activities.length);
      }

      els.crewBody.appendChild(fragment);
    });
  });
}

function uniqueCodesForDay(worker, dayIndex, key) {
  const values = worker.activities
    .filter((activity) => Number(activity.hours[dayIndex] || 0) > 0 && activity[key])
    .map((activity) => activity[key]);

  return [...new Set(values)].join(", ");
}

function dayTotalForType(worker, dayIndex, type) {
  return worker.activities
    .filter((activity) => activity.type === type)
    .reduce((total, activity) => total + Number(activity.hours[dayIndex] || 0), 0);
}

function workerSubpayTotal(worker) {
  return worker.activities.reduce((total, activity) => total + Number(activity.subpay || 0), 0);
}

function subpayFlagForDay(worker, dayIndex) {
  const hasSubpay = worker.activities.some((activity) => (
    Number(activity.subpay || 0) > 0 && Number(activity.hours[dayIndex] || 0) > 0
  ));

  return hasSubpay ? "Y" : "N";
}

function formattedNumber(value) {
  const number = Number(value || 0);
  return Number.isInteger(number) ? number.toString() : formatHours(number);
}

function renderOutputRow(label, dayValues, totalValue = "", nameCell = "") {
  const row = document.createElement("tr");
  if (nameCell) {
    row.appendChild(nameCell);
  }

  const labelCell = document.createElement("td");
  labelCell.textContent = label;
  row.appendChild(labelCell);

  dayValues.forEach((value) => {
    const cell = document.createElement("td");
    cell.textContent = value;
    row.appendChild(cell);
  });

  const totalCell = document.createElement("td");
  totalCell.textContent = totalValue;
  row.appendChild(totalCell);

  const rightLabelCell = document.createElement("td");
  rightLabelCell.textContent = label;
  row.appendChild(rightLabelCell);

  return row;
}

function renderFormattedOutput() {
  if (!els.formattedBody) {
    return;
  }

  els.formattedBody.replaceChildren();

  state.workers.forEach((worker) => {
    const nameCell = document.createElement("td");
    nameCell.className = "output-worker-name";
    nameCell.rowSpan = 5;
    nameCell.textContent = worker.name || "Worker";

    const workedDays = dayNames.map((_, index) => formattedNumber(dayTotalForType(worker, index, "worked")));
    const driveDays = dayNames.map((_, index) => formattedNumber(dayTotalForType(worker, index, "drive")));
    const jobDays = dayNames.map((_, index) => uniqueCodesForDay(worker, index, "jobNumber"));
    const laborDays = dayNames.map((_, index) => uniqueCodesForDay(worker, index, "laborCode"));
    const subpayDays = dayNames.map((_, index) => subpayFlagForDay(worker, index));
    const workedTotal = worker.activities
      .filter((activity) => activity.type === "worked")
      .reduce((total, activity) => total + sumActivity(activity), 0);
    const driveTotal = worker.activities
      .filter((activity) => activity.type === "drive")
      .reduce((total, activity) => total + sumActivity(activity), 0);

    els.formattedBody.appendChild(renderOutputRow(
      "Hours worked",
      workedDays,
      formattedNumber(workedTotal),
      nameCell
    ));
    els.formattedBody.appendChild(renderOutputRow("Drive time", driveDays, formattedNumber(driveTotal)));
    els.formattedBody.appendChild(renderOutputRow("Job number", jobDays));
    els.formattedBody.appendChild(renderOutputRow("Labor code", laborDays));
    els.formattedBody.appendChild(renderOutputRow("Subpay", subpayDays, formattedNumber(workerSubpayTotal(worker))));

    const spacer = document.createElement("tr");
    spacer.className = "output-spacer";
    const spacerCell = document.createElement("td");
    spacerCell.colSpan = 11;
    spacer.appendChild(spacerCell);
    els.formattedBody.appendChild(spacer);
  });
}

function findWorker(workerId) {
  return state.workers.find((worker) => worker.id === workerId);
}

function findActivity(worker, activityId) {
  return worker?.activities.find((activity) => activity.id === activityId);
}

function updateFromRow(row) {
  const worker = findWorker(row.dataset.workerId);
  const activity = findActivity(worker, row.dataset.activityId);
  if (!worker || !activity) {
    return;
  }

  const workerSelect = row.querySelector(".worker-select");
  const roleInput = row.querySelector(".worker-role");

  if (workerSelect) {
    const selectedValue = workerSelect.value;
    if (selectedValue.startsWith("manual:")) {
      worker.crewMemberId = "";
    } else if (selectedValue) {
      const crewMember = reference.crewMembers.find((member) => member.id === selectedValue);
      if (crewMember) {
        worker.crewMemberId = crewMember.id;
        worker.name = crewMemberName(crewMember);
        worker.role = crewMember.role;
      }
    } else {
      worker.crewMemberId = "";
      worker.name = "";
      worker.role = "";
    }
  }

  if (roleInput) {
    roleInput.value = worker.role;
  }

  activity.type = row.querySelector(".activity-type").value;
  activity.jobNumber = resolveJobNumber(row.querySelector(".job-number").value, activity.jobNumber);
  activity.laborCode = resolveLaborCode(row.querySelector(".labor-code").value, activity.laborCode);

  const subpayInput = row.querySelector(".subpay");
  subpayInput.value = normalizeMoney(subpayInput.value);
  activity.subpay = subpayInput.value;

  activity.hours = Array.from(row.querySelectorAll(".hour-input")).map((input) => {
    input.value = normalizeHour(input.value);
    return input.value;
  });
}

function resetLookupFields(row) {
  const worker = findWorker(row.dataset.workerId);
  const activity = findActivity(worker, row.dataset.activityId);
  if (!activity) {
    return;
  }

  row.querySelector(".job-number").value = activity.jobNumber;
  row.querySelector(".labor-code").value = activity.laborCode;
  hideJobSuggestions(row);
  hideLaborSuggestions(row);
}

function prepareOutput() {
  els.crewBody.querySelectorAll("tr").forEach((row) => {
    updateFromRow(row);
    resetLookupFields(row);
  });
  save();
  calculate();
}

function sumActivity(activity) {
  return activity.hours.reduce((sum, value) => sum + Number(value || 0), 0);
}

function calculate() {
  const dayTotals = Array(7).fill(0);
  let workedTotal = 0;
  let driveTotal = 0;
  let subpayTotal = 0;
  let overtime = 0;

  state.workers.forEach((worker) => {
    let workerWorkedTotal = 0;

    worker.activities.forEach((activity) => {
      const rowTotal = activity.hours.reduce((total, value, index) => {
        const hours = Number(value || 0);
        dayTotals[index] += hours;
        return total + hours;
      }, 0);

      if (activity.type === "drive") {
        driveTotal += rowTotal;
      } else {
        workedTotal += rowTotal;
        workerWorkedTotal += rowTotal;
      }

      subpayTotal += Number(activity.subpay || 0);

      const row = els.crewBody.querySelector(
        `tr[data-worker-id="${worker.id}"][data-activity-id="${activity.id}"]`
      );
      if (row) {
        row.querySelector(".row-total").textContent = formatHours(rowTotal);
      }
    });

    overtime += Math.max(workerWorkedTotal - 40, 0);
  });

  dayTotals.forEach((total, index) => {
    document.querySelector(`#day-total-${index}`).textContent = formatHours(total);
  });

  els.crewCount.textContent = state.workers.length.toString();
  els.workedHours.textContent = formatHours(workedTotal);
  els.driveHours.textContent = formatHours(driveTotal);
  els.totalHours.textContent = formatHours(workedTotal + driveTotal);
  els.overtimeHours.textContent = formatHours(overtime);
  els.subpayTotal.textContent = formatMoney(subpayTotal);
  els.grandTotal.textContent = formatHours(workedTotal + driveTotal);
}

function render() {
  els.weekStart.value = state.weekStart;
  els.weekEnd.value = state.weekEnd;
  els.weekNumber.value = state.weekNumber || "";
  els.weekNumberHeading.textContent = state.weekNumber || "--";
  updateWeekDateValidity();
  populateSubmittedBySelect();
  renderDayHeaders();
  renderRows();
  renderFormattedOutput();
  calculate();
}

function makeCsv() {
  const headers = [
    "Worker",
    "Role",
    "Activity",
    "Job number",
    "Labor code",
    "Subpay",
    ...dayNames,
    "Total"
  ];

  const rows = state.workers.flatMap((worker) => worker.activities.map((activity) => {
    const total = sumActivity(activity);
    return [
      worker.name,
      worker.role,
      activityLabels[activity.type],
      activity.jobNumber,
      activity.laborCode,
      activity.subpay || "0",
      ...activity.hours.map((value) => value || "0"),
      formatHours(total)
    ];
  }));

  const metaRows = [
    ["Week starting", state.weekStart],
    ["Week ending", state.weekEnd],
    ["Week #", state.weekNumber],
    ["Submitted by", state.submittedByName],
    []
  ];

  return [...metaRows, headers, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

async function downloadCsv() {
  prepareOutput();
  const csv = makeCsv();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const cleanDate = state.weekStart || "week";
  const filename = `crew-timesheet-${cleanDate}.csv`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  if (currentUser) {
    try {
      await uploadCsvExport(currentUser.uid, filename, csv);
    } catch (error) {
      console.warn("Unable to upload CSV export to Firebase Storage", error);
    }
  }
}

function addActivity(workerId) {
  const worker = findWorker(workerId);
  if (!worker) {
    return;
  }

  worker.activities.push(createActivity());
  save();
  render();
}

function removeActivity(workerId, activityId) {
  const worker = findWorker(workerId);
  if (!worker) {
    return;
  }

  worker.activities = worker.activities.filter((activity) => activity.id !== activityId);
  if (worker.activities.length === 0) {
    worker.activities.push(createActivity());
  }

  save();
  render();
}

function removeWorker(workerId) {
  state.workers = state.workers.filter((worker) => worker.id !== workerId);
  if (state.workers.length === 0) {
    state.workers.push(createWorker());
  }

  save();
  render();
}

function addWorkerToSheet() {
  const worker = createWorker();
  state.workers.push(worker);
  save();
  render();

  const row = els.crewBody.querySelector(`tr[data-worker-id="${worker.id}"]`);
  row?.scrollIntoView({ block: "center", behavior: "smooth" });
  row?.querySelector(".worker-select")?.focus();
}

function openSetup(section) {
  prepareOutput();
  window.location.href = `setup.html?section=${section}&return=timesheet`;
}

function openOutput(print = false) {
  prepareOutput();
  window.location.href = print ? "output.html?print=1" : "output.html";
}

els.weekStart.addEventListener("change", () => {
  setWeekFromStart(els.weekStart.value);
  save();
  render();
});

els.weekEnd.addEventListener("change", () => {
  setWeekFromEnd(els.weekEnd.value);
  save();
  render();
});

els.submittedBy.addEventListener("change", () => {
  if (els.submittedBy.value === "current-user") {
    state.submittedByCrewMemberId = "";
    state.submittedByName = currentUserDisplayName();
    save();
    render();
    return;
  }

  const crewMember = reference.crewMembers.find((member) => member.id === els.submittedBy.value);
  state.submittedByCrewMemberId = crewMember?.id || "";
  state.submittedByName = crewMember ? crewMemberName(crewMember) : "";
  save();
  render();
});

els.addSheetWorker.addEventListener("click", addWorkerToSheet);
els.openSetup.addEventListener("click", () => openSetup("crew"));
els.viewOutput.addEventListener("click", () => openOutput());

els.crewBody.addEventListener("input", (event) => {
  const row = event.target.closest("tr");
  if (!row) {
    return;
  }

  updateFromRow(row);
  if (event.target.closest(".job-number")) {
    renderJobSuggestions(row);
  }
  if (event.target.closest(".labor-code")) {
    renderLaborSuggestions(row);
  }
  save();
  renderFormattedOutput();
  calculate();
});

els.crewBody.addEventListener("focusin", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".job-number")) {
    return;
  }

  renderJobSuggestions(row);
});

els.crewBody.addEventListener("focusout", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".job-number")) {
    return;
  }

  setTimeout(() => resetLookupFields(row), 150);
});

els.crewBody.addEventListener("focusin", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".labor-code")) {
    return;
  }

  renderLaborSuggestions(row);
});

els.crewBody.addEventListener("focusout", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".labor-code")) {
    return;
  }

  setTimeout(() => resetLookupFields(row), 150);
});

els.crewBody.addEventListener("pointerdown", (event) => {
  const row = event.target.closest("tr");
  if (!row) {
    return;
  }

  const jobSuggestion = event.target.closest(".job-suggestion");
  if (jobSuggestion) {
    event.preventDefault();
    commitJobSuggestion(row, jobSuggestion.dataset.jobNumber);
    return;
  }

  const laborSuggestion = event.target.closest(".labor-suggestion");
  if (laborSuggestion) {
    event.preventDefault();
    commitLaborSuggestion(row, laborSuggestion.dataset.laborCode);
  }
});

els.crewBody.addEventListener("change", (event) => {
  const row = event.target.closest("tr");
  if (!row) {
    return;
  }

  updateFromRow(row);
  save();
  renderFormattedOutput();
  calculate();
});

els.crewBody.addEventListener("click", (event) => {
  const row = event.target.closest("tr");
  if (!row) {
    return;
  }

  const jobSuggestion = event.target.closest(".job-suggestion");
  if (jobSuggestion) {
    commitJobSuggestion(row, jobSuggestion.dataset.jobNumber);
    return;
  }

  const laborSuggestion = event.target.closest(".labor-suggestion");
  if (laborSuggestion) {
    commitLaborSuggestion(row, laborSuggestion.dataset.laborCode);
    return;
  }

  if (event.target.closest(".add-activity")) {
    addActivity(row.dataset.workerId);
  }

  if (event.target.closest(".remove-activity")) {
    removeActivity(row.dataset.workerId, row.dataset.activityId);
  }

  if (event.target.closest(".remove-worker")) {
    removeWorker(row.dataset.workerId);
  }
});

els.exportCsv.addEventListener("click", downloadCsv);
els.printSheet.addEventListener("click", () => {
  openOutput(true);
});

els.clearSheet.addEventListener("click", () => {
  const confirmed = confirm("Clear this weekly time sheet?");
  if (!confirmed) {
    return;
  }

  state.weekStart = weekStartForToday();
  state.weekEnd = addDaysToInput(state.weekStart, 6);
  state.weekNumber = weekNumberForStart(state.weekStart);
  state.submittedByCrewMemberId = "";
  state.submittedByName = "";
  state.workers = [createWorker()];
  save();
  render();
});

requireGoogleSignIn(async (user) => {
  currentUser = user;
  await loadReference();
  await load();
  if (defaultSubmittedByFromCurrentUser()) {
    save();
  }
  handleSetupReturn();
  render();
});
