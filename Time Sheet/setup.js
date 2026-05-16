import {
  loadReferenceData,
  requireGoogleSignIn,
  saveReferenceData
} from "./firebaseClient.js";

const REFERENCE_STORAGE_KEY = "crew-time-sheet-reference-v1";
const OLD_SHEET_STORAGE_KEY = "crew-weekly-time-sheet-v4";

const reference = {
  jobs: [],
  laborCodes: [],
  crewMembers: []
};

const params = new URLSearchParams(window.location.search);
const returnToTimeSheet = params.get("return") === "timesheet";
let currentUser = null;

const els = {
  tabs: document.querySelectorAll(".setup-tab"),
  sections: {
    crew: document.querySelector("#crew-section"),
    jobs: document.querySelector("#jobs-section"),
    labor: document.querySelector("#labor-section")
  },
  crewFirstName: document.querySelector("#new-crew-first-name"),
  crewLastName: document.querySelector("#new-crew-last-name"),
  crewRole: document.querySelector("#new-crew-role"),
  crewEmail: document.querySelector("#new-crew-email"),
  crewCell: document.querySelector("#new-crew-cell"),
  saveCrewMember: document.querySelector("#save-crew-member"),
  crewMemberCount: document.querySelector("#crew-member-count"),
  crewMemberListBody: document.querySelector("#crew-member-list-body"),
  jobNumber: document.querySelector("#new-job-number"),
  jobKeywords: document.querySelector("#new-job-keywords"),
  saveJob: document.querySelector("#save-job"),
  jobCount: document.querySelector("#job-count"),
  jobListBody: document.querySelector("#job-list-body"),
  laborCode: document.querySelector("#new-labor-code"),
  laborKeywords: document.querySelector("#new-labor-keywords"),
  saveLaborCode: document.querySelector("#save-labor-code"),
  laborCodeCount: document.querySelector("#labor-code-count"),
  laborCodeListBody: document.querySelector("#labor-code-list-body")
};

function createId() {
  return crypto.randomUUID();
}

function normalizeJob(job) {
  return {
    id: job.id || createId(),
    number: job.number || job.jobNumber || "",
    keywords: job.keywords || job.description || ""
  };
}

function normalizeLaborCode(laborCode) {
  return {
    id: laborCode.id || createId(),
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
    id: crewMember.id || createId(),
    firstName,
    lastName,
    name,
    role: crewMember.role || "",
    email: crewMember.email || "",
    cell: crewMember.cell || crewMember.cellPhone || crewMember.phone || ""
  };
}

function crewMemberName(member) {
  return `${member.firstName || ""} ${member.lastName || ""}`.trim() || member.name || "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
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

async function saveReference() {
  localStorage.setItem(REFERENCE_STORAGE_KEY, JSON.stringify(reference));
  if (currentUser) {
    await saveReferenceData(currentUser.uid, reference);
  }
}

function showSection(section) {
  Object.entries(els.sections).forEach(([name, node]) => {
    node.hidden = name !== section;
  });

  els.tabs.forEach((tab) => {
    const isActive = tab.dataset.section === section;
    tab.classList.toggle("primary", isActive);
  });
}

function renderCrewMembers() {
  els.crewMemberCount.textContent = reference.crewMembers.length.toString();
  els.crewMemberListBody.replaceChildren();

  reference.crewMembers.forEach((member) => {
    const row = document.createElement("tr");
    row.dataset.memberId = member.id;
    row.innerHTML = `
      <td>${escapeHtml(crewMemberName(member))}</td>
      <td>${escapeHtml(member.role)}</td>
      <td>${escapeHtml(member.email)}</td>
      <td>${escapeHtml(member.cell)}</td>
      <td>
        ${returnToTimeSheet ? '<button class="small-button use-crew-member" type="button">Use</button>' : ""}
        <button class="small-button danger remove-crew-member" type="button">Remove</button>
      </td>
    `;
    els.crewMemberListBody.appendChild(row);
  });
}

function renderJobs() {
  els.jobCount.textContent = reference.jobs.length.toString();
  els.jobListBody.replaceChildren();

  reference.jobs.forEach((job) => {
    const row = document.createElement("tr");
    row.dataset.jobId = job.id;
    row.innerHTML = `
      <td>${escapeHtml(job.number)}</td>
      <td>${escapeHtml(job.keywords)}</td>
      <td><button class="small-button danger remove-job" type="button">Remove</button></td>
    `;
    els.jobListBody.appendChild(row);
  });
}

function renderLaborCodes() {
  els.laborCodeCount.textContent = reference.laborCodes.length.toString();
  els.laborCodeListBody.replaceChildren();

  reference.laborCodes.forEach((laborCode) => {
    const row = document.createElement("tr");
    row.dataset.laborCodeId = laborCode.id;
    row.innerHTML = `
      <td>${escapeHtml(laborCode.code)}</td>
      <td>${escapeHtml(laborCode.keywords)}</td>
      <td><button class="small-button danger remove-labor-code" type="button">Remove</button></td>
    `;
    els.laborCodeListBody.appendChild(row);
  });
}

function render() {
  renderCrewMembers();
  renderJobs();
  renderLaborCodes();
}

function returnWithCrewMember(memberId) {
  window.location.href = `index.html?addWorker=${encodeURIComponent(memberId)}`;
}

function firebaseErrorMessage(error) {
  const code = error?.code ? ` (${error.code})` : "";
  const message = error?.message ? ` ${error.message}` : "";
  return `${code}${message}`.trim();
}

function alertLocalSaveWithCloudError(itemName, error) {
  alert(`${itemName} was saved on this computer, but Firebase sync failed: ${firebaseErrorMessage(error) || "unknown error"}`);
}

async function saveCrewMember() {
  const firstName = els.crewFirstName.value.trim();
  const lastName = els.crewLastName.value.trim();
  const name = `${firstName} ${lastName}`.trim();
  const role = els.crewRole.value.trim();
  const email = els.crewEmail.value.trim().toLowerCase();
  const cell = els.crewCell.value.trim();
  if (!name) {
    els.crewFirstName.focus();
    return;
  }

  const existing = reference.crewMembers.find((member) => (
    (email && member.email?.toLowerCase() === email)
    || crewMemberName(member).toLowerCase() === name.toLowerCase()
  ));
  let member;

  if (existing) {
    existing.firstName = firstName;
    existing.lastName = lastName;
    existing.name = name;
    existing.role = role;
    existing.email = email;
    existing.cell = cell;
    member = existing;
  } else {
    member = { id: createId(), firstName, lastName, name, role, email, cell };
    reference.crewMembers.push(member);
  }

  reference.crewMembers.sort((a, b) => crewMemberName(a).localeCompare(crewMemberName(b)));
  els.saveCrewMember.disabled = true;

  try {
    await saveReference();
  } catch (error) {
    console.warn("Unable to save crew member to Firestore", error);
    alertLocalSaveWithCloudError("Crew member", error);
  }

  if (returnToTimeSheet) {
    returnWithCrewMember(member.id);
    return;
  }

  els.crewFirstName.value = "";
  els.crewLastName.value = "";
  els.crewRole.value = "";
  els.crewEmail.value = "";
  els.crewCell.value = "";
  renderCrewMembers();
  els.saveCrewMember.disabled = false;
  els.crewFirstName.focus();
}

async function saveJob() {
  const number = els.jobNumber.value.trim();
  const keywords = els.jobKeywords.value.trim();
  if (!number) {
    els.jobNumber.focus();
    return;
  }

  const existing = reference.jobs.find((job) => job.number.toLowerCase() === number.toLowerCase());
  if (existing) {
    existing.number = number;
    existing.keywords = keywords;
  } else {
    reference.jobs.push({ id: createId(), number, keywords });
  }

  reference.jobs.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  els.saveJob.disabled = true;

  try {
    await saveReference();
  } catch (error) {
    console.warn("Unable to save job to Firestore", error);
    alertLocalSaveWithCloudError("Job", error);
  }

  els.jobNumber.value = "";
  els.jobKeywords.value = "";
  renderJobs();
  els.saveJob.disabled = false;
  els.jobNumber.focus();
}

async function saveLaborCode() {
  const code = els.laborCode.value.trim();
  const keywords = els.laborKeywords.value.trim();
  if (!code) {
    els.laborCode.focus();
    return;
  }

  const existing = reference.laborCodes.find((laborCode) => (
    laborCode.code.toLowerCase() === code.toLowerCase()
  ));
  if (existing) {
    existing.code = code;
    existing.keywords = keywords;
  } else {
    reference.laborCodes.push({ id: createId(), code, keywords });
  }

  reference.laborCodes.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  els.saveLaborCode.disabled = true;

  try {
    await saveReference();
  } catch (error) {
    console.warn("Unable to save labor code to Firestore", error);
    alertLocalSaveWithCloudError("Labor code", error);
  }

  els.laborCode.value = "";
  els.laborKeywords.value = "";
  renderLaborCodes();
  els.saveLaborCode.disabled = false;
  els.laborCode.focus();
}

els.tabs.forEach((tab) => {
  tab.addEventListener("click", () => showSection(tab.dataset.section));
});

els.saveCrewMember.addEventListener("click", saveCrewMember);
els.saveJob.addEventListener("click", saveJob);
els.saveLaborCode.addEventListener("click", saveLaborCode);

[els.crewFirstName, els.crewLastName, els.crewRole, els.crewEmail, els.crewCell].forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      saveCrewMember();
    }
  });
});

[els.jobNumber, els.jobKeywords].forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      saveJob();
    }
  });
});

[els.laborCode, els.laborKeywords].forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      saveLaborCode();
    }
  });
});

els.crewMemberListBody.addEventListener("click", (event) => {
  const row = event.target.closest("tr");
  if (!row) {
    return;
  }

  if (event.target.closest(".use-crew-member")) {
    returnWithCrewMember(row.dataset.memberId);
  }

  if (event.target.closest(".remove-crew-member")) {
    reference.crewMembers = reference.crewMembers.filter((member) => member.id !== row.dataset.memberId);
    saveReference().catch((error) => console.warn("Unable to remove crew member", error));
    renderCrewMembers();
  }
});

els.jobListBody.addEventListener("click", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".remove-job")) {
    return;
  }

  reference.jobs = reference.jobs.filter((job) => job.id !== row.dataset.jobId);
  saveReference().catch((error) => console.warn("Unable to remove job", error));
  renderJobs();
});

els.laborCodeListBody.addEventListener("click", (event) => {
  const row = event.target.closest("tr");
  if (!row || !event.target.closest(".remove-labor-code")) {
    return;
  }

  reference.laborCodes = reference.laborCodes.filter((laborCode) => laborCode.id !== row.dataset.laborCodeId);
  saveReference().catch((error) => console.warn("Unable to remove labor code", error));
  renderLaborCodes();
});

requireGoogleSignIn(async (user) => {
  currentUser = user;
  await loadReference();
  render();
  showSection(params.get("section") || "crew");
});
