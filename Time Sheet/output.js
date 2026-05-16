import {
  loadSheetData,
  requireGoogleSignIn
} from "./firebaseClient.js";

const SHEET_STORAGE_KEY = "crew-weekly-time-sheet-v5";
const OLD_SHEET_STORAGE_KEY = "crew-weekly-time-sheet-v4";
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const state = {
  weekStart: "",
  weekEnd: "",
  weekNumber: "",
  submittedByName: "",
  workers: []
};

let currentUser = null;

const els = {
  outputWeek: document.querySelector("#output-week"),
  outputWeekEnd: document.querySelector("#output-week-end"),
  outputWeekNumberHeading: document.querySelector("#output-week-number-heading"),
  outputSubmittedBy: document.querySelector("#output-submitted-by"),
  outputWorkerCount: document.querySelector("#output-worker-count"),
  formattedBody: document.querySelector("#formatted-body"),
  printOutput: document.querySelector("#print-output")
};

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

function addDays(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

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
      jobNumber: activity.jobNumber || "",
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

function applySheetData(data) {
  state.weekStart = data?.weekStart || weekStartForToday();
  state.weekEnd = data?.weekEnd || addDaysToInput(state.weekStart, 6);
  state.weekNumber = data?.weekNumber || weekNumberForStart(state.weekStart);
  state.submittedByName = data?.submittedByName || "";
  state.workers = Array.isArray(data?.workers) ? data.workers.map(normalizeWorker) : [];
}

async function load() {
  const saved = localStorage.getItem(SHEET_STORAGE_KEY) || localStorage.getItem(OLD_SHEET_STORAGE_KEY);
  if (saved) {
    try {
      applySheetData(JSON.parse(saved));
      return;
    } catch {
      applySheetData({});
    }
  }

  if (currentUser) {
    try {
      const cloudSheet = await loadSheetData(currentUser.uid);
      if (cloudSheet) {
        applySheetData(cloudSheet);
        localStorage.setItem(SHEET_STORAGE_KEY, JSON.stringify(state));
        return;
      }
    } catch (error) {
      console.warn("Unable to load time sheet from Firestore", error);
    }
  }

  applySheetData({});
}

function formatHours(value) {
  return Number(value || 0).toFixed(2);
}

function formattedNumber(value) {
  const number = Number(value || 0);
  return Number.isInteger(number) ? number.toString() : formatHours(number);
}

function sumActivity(activity) {
  return activity.hours.reduce((sum, value) => sum + Number(value || 0), 0);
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

function renderDayHeaders() {
  document.querySelectorAll("thead th[data-output-day]").forEach((heading) => {
    const index = Number(heading.dataset.outputDay);
    const dateLabel = state.weekStart ? addDays(state.weekStart, index) : dayNames[index];
    heading.textContent = `${dayNames[index]} ${dateLabel}`;
  });
}

function renderFormattedOutput() {
  els.formattedBody.replaceChildren();

  if (state.workers.length === 0) {
    const emptyRow = document.createElement("tr");
    const emptyCell = document.createElement("td");
    emptyCell.colSpan = 11;
    emptyCell.textContent = "No workers have been added to this time sheet.";
    emptyRow.appendChild(emptyCell);
    els.formattedBody.appendChild(emptyRow);
    return;
  }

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

function render() {
  els.outputWeek.value = state.weekStart || "";
  els.outputWeekEnd.value = state.weekEnd || "";
  els.outputWeekNumberHeading.textContent = state.weekNumber || "--";
  els.outputSubmittedBy.value = state.submittedByName || "";
  els.outputWorkerCount.textContent = `${state.workers.length} ${state.workers.length === 1 ? "worker" : "workers"}`;
  renderDayHeaders();
  renderFormattedOutput();
}

els.printOutput.addEventListener("click", () => window.print());

requireGoogleSignIn(async (user) => {
  currentUser = user;
  await load();
  render();

  if (new URLSearchParams(window.location.search).get("print") === "1") {
    window.setTimeout(() => window.print(), 250);
  }
});
