import { useEffect, useMemo, useState } from "react";
import { getAppointments, updateAppointment } from "../../services/appointmentService";
import { getPrescriptions, createPrescription, updatePrescription } from "../../services/prescriptionService";
import { apiRequest } from "../../services/api";
import { uploadFile, downloadFileBlob, deleteFile, getFiles } from "../../services/fileService";
import ConsultationRoom from "../ConsultationRoom";

const TABS = [
  {
    key: "dashboard-overview",
    label: "Dashboard",
    mainTab: "dashboard",
    items: [
      { key: "dashboard-total-patients", label: "Overview", targetTab: "dashboard" },
      { key: "dashboard-appointments-count", label: "Statistics", targetTab: "dashboard" }
    ]
  },
  {
    key: "appointment-management",
    label: "Appointments",
    mainTab: "appointments",
    items: [
      { key: "appointments-upcoming", label: "Upcoming", targetTab: "appointments" },
      { key: "appointments-past", label: "Past", targetTab: "appointments" },
      { key: "appointments-requests", label: "Requests", targetTab: "appointments" },
      { key: "appointments-schedule", label: "Schedule", targetTab: "appointments" }
    ]
  },
  {
    key: "patient-interaction",
    label: "Patients",
    mainTab: "interaction",
    items: [
      { key: "interaction-details", label: "Patient List", targetTab: "interaction" },
      { key: "interaction-chat", label: "Messages", targetTab: "interaction" },
      { key: "interaction-virtual", label: "Consultations", targetTab: "interaction" }
    ]
  },
  {
    key: "medical-records",
    label: "Medical Records",
    mainTab: "records",
    items: [
      { key: "records-history", label: "History", targetTab: "records" },
      { key: "records-diagnosis", label: "Diagnosis", targetTab: "records" },
      { key: "records-notes", label: "Notes", targetTab: "records" },
      { key: "records-files", label: "Upload Files", targetTab: "records" }
    ]
  },
  {
    key: "prescription-management",
    label: "Prescriptions",
    mainTab: "prescriptions",
    items: [
      { key: "prescriptions-create", label: "Create", targetTab: "prescriptions" },
      { key: "prescriptions-edit", label: "Edit", targetTab: "prescriptions" },
      { key: "prescriptions-send", label: "Send", targetTab: "prescriptions" }
    ]
  },
  {
    key: "reports",
    label: "Reports",
    mainTab: "reports",
    items: [
      { key: "reports-consultation-history", label: "Consultation History", targetTab: "reports" },
      { key: "reports-performance-stats", label: "Performance Stats", targetTab: "reports" }
    ]
  },
  {
    key: "availability-settings",
    label: "Availability",
    mainTab: "availability",
    items: [
      { key: "availability-working-hours", label: "Working Hours", targetTab: "availability" },
      { key: "availability-manage-slots", label: "Manage Slots", targetTab: "availability" }
    ]
  },
  {
    key: "profile",
    label: "Profile",
    mainTab: "profile",
    items: [
      { key: "profile-view", label: "View Profile", targetTab: "profile" },
      { key: "profile-edit", label: "Edit Profile", targetTab: "profile" }
    ]
  }
];

const CURRENT_DOCTOR_NAME = "Doctor";

const profileDefaults = {
  fullName: CURRENT_DOCTOR_NAME,
  specialization: "",
  experience: "",
  email: "",
  phone: "",
  department: "",
  bio: ""
};

function sanitizeDoctorProfile(profile, currentUsername) {
  const normalized = {
    ...profileDefaults,
    ...(profile && typeof profile === "object" ? profile : {})
  };

  const isLegacyProfile =
    normalized.fullName === "Dr. Michael Chen" &&
    normalized.email === "michael.chen@hospital.com";

  if (isLegacyProfile) {
    return {
      ...profileDefaults,
      fullName: currentUsername || "Doctor"
    };
  }

  return {
    ...normalized,
    fullName: normalized.fullName || currentUsername || "Doctor"
  };
}

function normalizeAppointment(entry) {
  return {
    id: entry.id || `AP-${Date.now()}`,
    patientId: entry.patient_id || entry.patientId || "",
    doctorName: entry.doctorName || CURRENT_DOCTOR_NAME,
    patientName: entry.patientName || entry.patient || "Patient",
    specialization: entry.specialization || "General",
    date: entry.date || "2026-03-25",
    time: entry.time || "10:00",
    type: entry.type || "Consultation",
    status: entry.status === "Upcoming" ? "Confirmed" : entry.status || "Requested"
  };
}

function formatFileSize(size) {
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function DoctorModule({ currentUsername = "doctor" }) {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [activeSubNavKey, setActiveSubNavKey] = useState("dashboard-total-patients");
  const [openGroups, setOpenGroups] = useState({
    "dashboard-overview": true,
    "appointment-management": false,
    "patient-interaction": false,
    "medical-records": false,
    "prescription-management": false,
    reports: false,
    "availability-settings": false,
    profile: false
  });
  const [uiNotice, setUiNotice] = useState("");
  const [appointmentRows, setAppointmentRows] = useState([]);
  const [patientSearch, setPatientSearch] = useState("");
  const [recordForm, setRecordForm] = useState({ patientId: "", diagnosis: "", symptoms: "", notes: "" });
  const [medicalRecords, setMedicalRecords] = useState([]);
  const [fileUploadPatientId, setFileUploadPatientId] = useState("");
  const [uploadedFileSearch, setUploadedFileSearch] = useState("");
  const [pendingPatientFiles, setPendingPatientFiles] = useState([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [uploadedPatientFiles, setUploadedPatientFiles] = useState([]);
  const [previewFile, setPreviewFile] = useState(null);
  const [consultationLogs, setConsultationLogs] = useState([]);
  const [prescriptionForm, setPrescriptionForm] = useState({
    patientId: "",
    medicine: "",
    dosage: "",
    duration: "",
    sendToPatient: true,
    sendToPharmacist: true
  });
  const [editingPrescriptionId, setEditingPrescriptionId] = useState("");
  const [prescriptions, setPrescriptions] = useState([]);
  const [availability, setAvailability] = useState(() => ({
    monday: "", tuesday: "", wednesday: "", thursday: "", friday: "", saturday: "", slotDuration: "30", maxSlotsPerHour: "2", breakWindow: ""
  }));
  const [availabilityRows, setAvailabilityRows] = useState([]);
  const [profileForm, setProfileForm] = useState(() =>
    sanitizeDoctorProfile({}, currentUsername)
  );
  const [profileDraft, setProfileDraft] = useState(() =>
    sanitizeDoctorProfile({}, currentUsername)
  );
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [consultationModal, setConsultationModal] = useState({
    open: false,
    patientName: "",
    mode: "",
    note: ""
  });
  const [activeConsultationId, setActiveConsultationId] = useState("");
  const [scheduleForm, setScheduleForm] = useState({ date: "", time: "", reason: "" });
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [showMessagesPanel, setShowMessagesPanel] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [doctorMessages, setDoctorMessages] = useState([]);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const PATIENTS = useMemo(() => {
    const unique = new Map();
    appointmentRows.forEach((entry) => {
      if (entry.patientId && !unique.has(String(entry.patientId))) {
        unique.set(String(entry.patientId), { id: entry.patientId, name: entry.patientName, age: "-", history: "Appointment patient", lastVisit: entry.date });
      }
    });
    return Array.from(unique.values());
  }, [appointmentRows]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getAppointments(),
      getPrescriptions(),
      apiRequest("/api/medical-records"),
      apiRequest("/api/doctor/availability"),
      apiRequest("/api/doctor/profile"),
      getFiles()
    ])
      .then(([appointmentResult, prescriptionResult, recordResult, availabilityResult, profileResult, fileResult]) => {
        if (!active) return;
        setAppointmentRows((appointmentResult.data || []).map((entry) => normalizeAppointment({ ...entry, doctorName: entry.doctor_name, patientName: entry.patient_name, patient_id: entry.patient_id, specialization: entry.specialization, date: entry.scheduled_at?.slice(0, 10), time: entry.scheduled_at?.slice(11, 16), status: entry.status?.toLowerCase() })));
        setPrescriptions(prescriptionResult.data || []);
        setMedicalRecords(recordResult.data || []);
        setAvailabilityRows(availabilityResult.data || []);
        setUploadedPatientFiles((fileResult.data || []).map((f) => ({
          id: f.id,
          patientName: f.patient_name,
          fileName: f.file_name,
          fileType: f.mime_type,
          fileSize: f.file_size,
          uploadedAt: f.created_at?.slice(0, 10)
        })));
        const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
        setAvailability((previous) => (availabilityResult.data || []).reduce((next, row) => ({ ...next, [dayNames[row.day_of_week - 1]]: `${String(row.start_time).slice(0, 5)} - ${String(row.end_time).slice(0, 5)}`, slotDuration: String(row.slot_minutes) }), previous));
        if (profileResult.data) setProfileForm((previous) => ({ ...previous, fullName: profileResult.data.name, email: profileResult.data.email, phone: profileResult.data.phone || "", specialization: profileResult.data.specialization || "", experience: String(profileResult.data.experience_years || ""), bio: profileResult.data.bio || "" }));
      })
      .catch((error) => showNotice(error.message));
    return () => { active = false; };
  }, []);

  const showNotice = (message) => {
    setUiNotice(message);
    window.setTimeout(() => setUiNotice(""), 2500);
  };

  const activeTabLabel = useMemo(() => {
    const group = TABS.find((entry) => entry.mainTab === activeTab);
    return group ? group.label : "Doctor Dashboard";
  }, [activeTab]);

  const navigateToTab = (tab, nextSubNavKey = "") => {
    setActiveTab(tab);
    setActiveSubNavKey(nextSubNavKey);
  };

  const handleMainNavClick = (group) => {
    setOpenGroups((prev) => ({
      ...prev,
      [group.key]: !prev[group.key]
    }));
    if (!openGroups[group.key]) {
      setActiveTab(group.mainTab);
      setActiveSubNavKey("");
    }
  };

  const handleSubNavClick = (subItem) => {
    setActiveSubNavKey(subItem.key);
    setActiveTab(subItem.targetTab);

    if (subItem.key === "profile-edit") {
      setIsEditingProfile(true);
    }
    if (subItem.key === "profile-view") {
      setIsEditingProfile(false);
    }
    if (subItem.key === "interaction-chat") {
      setShowMessagesPanel(true);
    }
  };

  const isSubSectionVisible = (keys) => {
    if (!activeSubNavKey) {
      return true;
    }

    const selected = TABS.flatMap((group) => group.items).find((item) => item.key === activeSubNavKey);
    if (!selected || selected.targetTab !== activeTab) {
      return true;
    }

    return keys.includes(activeSubNavKey);
  };

  const doctorAppointments = useMemo(
    () => appointmentRows,
    [appointmentRows]
  );

  const upcomingAppointments = useMemo(
    () => doctorAppointments.filter((entry) => ["Confirmed", "Requested"].includes(entry.status)),
    [doctorAppointments]
  );
  const pastAppointments = useMemo(
    () => doctorAppointments.filter((entry) => ["Completed", "Rejected", "Cancelled"].includes(entry.status)),
    [doctorAppointments]
  );

  const doctorPrescriptions = useMemo(
    () => prescriptions,
    [prescriptions]
  );

  const selectedPatient = useMemo(
    () => PATIENTS.find((patient) => patient.id === selectedPatientId) || PATIENTS[0] || null,
    [selectedPatientId]
  );

  const notifications = useMemo(() => {
    const appointmentAlerts = doctorAppointments
      .filter((entry) => entry.status === "Requested")
      .map((entry) => ({
        id: `appt-${entry.id}`,
        text: `New appointment request from ${entry.patientName} on ${entry.date} ${entry.time}`
      }));

    const messageAlerts = consultationLogs.slice(0, 4).map((entry, index) => ({
      id: `msg-${entry.date}-${entry.patient}-${index}`,
      text: `Message update from ${entry.patient} (${entry.mode})`
    }));

    const prescriptionAlerts = doctorPrescriptions.slice(0, 2).map((entry) => ({
      id: `rx-${entry.id}`,
      text: `Prescription ready: ${entry.medicine} for ${entry.patientName}`
    }));

    return [...appointmentAlerts, ...messageAlerts, ...prescriptionAlerts];
  }, [doctorAppointments, consultationLogs, doctorPrescriptions]);

  const unreadNotifications = useMemo(
    () => notifications.filter((entry) => !readNotificationIds.includes(entry.id)),
    [notifications, readNotificationIds]
  );

  const filteredPatients = useMemo(() => {
    const query = patientSearch.trim().toLowerCase();
    if (!query) {
      return PATIENTS;
    }

    return PATIENTS.filter((patient) => {
      return (
        patient.name.toLowerCase().includes(query) ||
        patient.history.toLowerCase().includes(query) ||
        String(patient.age).includes(query)
      );
    });
  }, [patientSearch]);

  const filteredUploadedPatientFiles = useMemo(() => {
    const query = uploadedFileSearch.trim().toLowerCase();
    if (!query) {
      return uploadedPatientFiles;
    }

    return uploadedPatientFiles.filter((entry) =>
      (entry.patientName || "").toLowerCase().includes(query)
    );
  }, [uploadedPatientFiles, uploadedFileSearch]);

  const nextUpcoming = upcomingAppointments[0];
  const doctorHomeCards = useMemo(
    () => [
      {
        key: "appointments",
        label: "Today's Appointments",
        value: upcomingAppointments.length,
        detail: `${upcomingAppointments.filter((entry) => entry.status === "Confirmed").length} confirmed, ${upcomingAppointments.filter((entry) => entry.status === "Requested").length} pending`
      },
      {
        key: "interaction",
        label: "Total Patients",
        value: PATIENTS.length,
        detail: "Active patients under care"
      },
      {
        key: "records",
        label: "Pending Reviews",
        value: medicalRecords.length,
        detail: "Medical records to review"
      },
      {
        key: "appointments",
        label: "Next Appointment",
        value: nextUpcoming ? `${nextUpcoming.time}` : "-",
        detail: nextUpcoming ? `${nextUpcoming.patientName} - ${nextUpcoming.type}` : "No confirmed appointments"
      }
    ],
    [upcomingAppointments, medicalRecords.length, nextUpcoming]
  );

  const updateAppointmentStatus = async (id, nextStatus) => {
    const selected = doctorAppointments.find((row) => row.id === id);
    try { await updateAppointment(id, { status: nextStatus.toUpperCase() }); setAppointmentRows((prev) => prev.map((row) => (row.id === id ? { ...row, status: nextStatus } : row))); if (selected) showNotice(`Appointment for ${selected.patientName} marked as ${nextStatus}.`); } catch (error) { showNotice(error.message); }
  };

  const handleRecordChange = (event) => {
    const { name, value } = event.target;
    setRecordForm((prev) => ({ ...prev, [name]: value }));
  };

  const handlePrescriptionChange = (event) => {
    const { name, value, checked, type } = event.target;
    setPrescriptionForm((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value
    }));
  };

  const handleAvailabilityChange = (event) => {
    const { name, value } = event.target;
    setAvailability((prev) => ({ ...prev, [name]: value }));
  };

  const handleProfileChange = (event) => {
    const { name, value } = event.target;
    setProfileDraft((prev) => ({ ...prev, [name]: value }));
  };

  const saveAvailabilitySettings = async () => {
    const dayNames = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    try {
      for (let index = 0; index < dayNames.length; index += 1) {
        const value = availability[dayNames[index]] || "";
        if (value.toLowerCase() === "closed" || !value.trim()) continue;
        const [startTime, endTime] = value.split("-").map((part) => part.trim());
        if (!startTime || !endTime) throw new Error(`Use HH:MM - HH:MM for ${dayNames[index]}`);
        const existing = availabilityRows.find((row) => row.day_of_week === index + 1);
        const payload = { day_of_week: index + 1, start_time: `${startTime}:00`.slice(0, 8), end_time: `${endTime}:00`.slice(0, 8), slot_minutes: Number(availability.slotDuration) || 30 };
        await apiRequest(existing ? `/api/doctor/availability/${existing.id}` : "/api/doctor/availability", { method: existing ? "PUT" : "POST", body: JSON.stringify(payload) });
      }
      const result = await apiRequest("/api/doctor/availability");
      setAvailabilityRows(result.data || []);
      showNotice("Availability settings saved.");
    } catch (error) { showNotice(error.message); }
  };

  const removeAvailability = async (id) => {
    try { await apiRequest(`/api/doctor/availability/${id}`, { method: "DELETE" }); setAvailabilityRows((previous) => previous.filter((row) => row.id !== id)); showNotice("Availability removed."); } catch (error) { showNotice(error.message); }
  };

  const startPatientCommunication = (patientName, mode) => {
    setConsultationModal({
      open: true,
      patientName,
      mode,
      note: ""
    });
  };

  const closeConsultationModal = () => {
    setConsultationModal({ open: false, patientName: "", mode: "", note: "" });
  };

  const submitConsultationStart = async () => {
    if (!consultationModal.note.trim()) {
      showNotice("Please add consultation reason or notes before starting.");
      return;
    }

    try {
      const appointment = doctorAppointments.find((entry) => entry.patientName === consultationModal.patientName);
      if (!appointment) { showNotice("A matching appointment is required to start a consultation."); return; }
      const result = await apiRequest("/api/consultations", { method: "POST", body: JSON.stringify({ appointment_id: appointment.id, notes: consultationModal.note.trim() }) });
      setActiveConsultationId(String(result.data?.id || ""));
      const messages = await apiRequest(`/api/consultations/${result.data?.id}/messages`);
      setDoctorMessages(messages.data || []);
    } catch (error) { showNotice(error.message); return; }
    const today = new Date().toISOString().slice(0, 10);
    setConsultationLogs((prev) => [
      {
        date: today,
        patient: consultationModal.patientName,
        mode: consultationModal.mode,
        note: consultationModal.note.trim()
      },
      ...prev
    ]);

    showNotice(`${consultationModal.mode} started with ${consultationModal.patientName}.`);
    closeConsultationModal();
  };

  const handleNotificationsAction = (action) => {
    if (action === "mark-read") {
      setReadNotificationIds(notifications.map((entry) => entry.id));
      showNotice("All notifications marked as read.");
      return;
    }

    setShowMessagesPanel((prev) => !prev);
    showNotice("Messages panel opened.");
  };

  const addScheduleBlock = () => {
    if (!scheduleForm.date || !scheduleForm.time || !scheduleForm.reason.trim()) {
      showNotice("Please complete date, time, and reason.");
      return;
    }

    setScheduleBlocks((prev) => [
      {
        id: `SCH-${Date.now()}`,
        date: scheduleForm.date,
        time: scheduleForm.time,
        reason: scheduleForm.reason.trim()
      },
      ...prev
    ]);
    setScheduleForm({ date: "", time: "", reason: "" });
    showNotice("Schedule updated.");
  };

  const removeScheduleBlock = (id) => {
    setScheduleBlocks((prev) => prev.filter((entry) => entry.id !== id));
    showNotice("Schedule entry removed.");
  };

  const sendDoctorMessage = async () => {
    if (!selectedPatient || !messageDraft.trim()) {
      showNotice("Select patient and enter a message.");
      return;
    }

    if (!activeConsultationId) {
      showNotice("Start a consultation before sending messages.");
      return;
    }
    try {
      const sentMessage = await apiRequest(`/api/consultations/${activeConsultationId}/messages`, { method: "POST", body: JSON.stringify({ message: messageDraft.trim() }) });
      setDoctorMessages((prev) => [...prev, sentMessage.data]);
    } catch (error) {
      showNotice(error.message);
      return;
    }
    setMessageDraft("");
    showNotice(`Message sent to ${selectedPatient.name}.`);
  };

  const saveDoctorProfile = async () => {
    if (
      !profileDraft.fullName.trim() ||
      !profileDraft.specialization.trim() ||
      !profileDraft.experience.trim() ||
      !profileDraft.email.trim() ||
      !profileDraft.phone.trim() ||
      !profileDraft.department.trim()
    ) {
      showNotice("Please complete all required profile fields.");
      return;
    }

    try { await apiRequest("/api/doctor/profile", { method: "PUT", body: JSON.stringify({ name: profileDraft.fullName, specialization: profileDraft.specialization, experience_years: Number(profileDraft.experience), phone: profileDraft.phone, bio: profileDraft.bio }) }); setProfileForm(profileDraft); setIsEditingProfile(false); showNotice("Profile updated successfully."); } catch (error) { showNotice(error.message); }
  };

  const cancelProfileEdit = () => {
    setProfileDraft(profileForm);
    setIsEditingProfile(false);
  };

  const saveMedicalRecord = async () => {
    const selectedPatient = PATIENTS.find((patient) => patient.id === recordForm.patientId);
    if (!selectedPatient) {
      showNotice("Please select a valid patient.");
      return;
    }

    if (!recordForm.diagnosis.trim() && !recordForm.symptoms.trim() && !recordForm.notes.trim()) {
      showNotice("Add diagnosis, symptoms, or notes before saving.");
      return;
    }

    try { await apiRequest("/api/medical-records", { method: "POST", body: JSON.stringify({ patient_id: selectedPatient.id, diagnosis: recordForm.diagnosis.trim(), symptoms: recordForm.symptoms.trim(), notes: recordForm.notes.trim() }) }); const result = await apiRequest("/api/medical-records"); setMedicalRecords(result.data || []); } catch (error) { showNotice(error.message); return; }

    setRecordForm((prev) => ({ ...prev, diagnosis: "", symptoms: "", notes: "" }));
    showNotice(`Medical record updated for ${selectedPatient.name}.`);
  };

  const uploadPatientFiles = async () => {
    const selectedPatient = PATIENTS.find((patient) => patient.id === fileUploadPatientId);
    if (!selectedPatient || pendingPatientFiles.length === 0) {
      showNotice("Select a patient and at least one file.");
      return;
    }
    try {
      for (const file of pendingPatientFiles) {
        await uploadFile(file, selectedPatient.id);
      }
      setPendingPatientFiles([]);
      setFileInputKey((prev) => prev + 1);
      const res = await getFiles();
      setUploadedPatientFiles((res.data || []).map((f) => ({
        id: f.id,
        patientName: f.patient_name || selectedPatient.name,
        fileName: f.file_name,
        fileType: f.mime_type,
        fileSize: f.file_size,
        uploadedAt: f.created_at?.slice(0, 10) || new Date().toISOString().slice(0, 10)
      })));
      showNotice("Medical files uploaded successfully.");
    } catch (error) {
      showNotice(error.message || "Failed to upload files.");
    }
  };

  const downloadUploadedFile = async (entry) => {
    try {
      await downloadFileBlob(entry.id, entry.fileName);
      showNotice(`Downloaded ${entry.fileName}.`);
    } catch (error) {
      showNotice(error.message || `Unable to download ${entry.fileName}.`);
    }
  };

  const deleteUploadedFile = async (id) => {
    try {
      await deleteFile(id);
      setUploadedPatientFiles((prev) => prev.filter((entry) => entry.id !== id));
      showNotice("File deleted successfully.");
    } catch (error) {
      showNotice(error.message || "Failed to delete file.");
    }
  };

  const isPreviewableFile = (entry) => {
    const type = (entry.fileType || "").toLowerCase();
    return type.startsWith("image/") || type.includes("pdf") || type.startsWith("text/");
  };

  const createPrescriptionRecord = async () => {
    const selectedPatient = PATIENTS.find((patient) => patient.id === prescriptionForm.patientId);
    if (!selectedPatient) {
      showNotice("Please select a valid patient.");
      return;
    }

    if (!prescriptionForm.medicine.trim() || !prescriptionForm.dosage.trim() || !prescriptionForm.duration.trim()) {
      showNotice("Please fill medicine, dosage, and duration.");
      return;
    }

    try { const payload = { patient_id: selectedPatient.id, medicine_name: prescriptionForm.medicine.trim(), dosage: prescriptionForm.dosage.trim(), frequency: "As directed", duration: prescriptionForm.duration.trim(), quantity: 1 }; if (editingPrescriptionId) await updatePrescription(editingPrescriptionId, payload); else await createPrescription(payload); const result = await getPrescriptions(); setPrescriptions(result.data || []); } catch (error) { showNotice(error.message); return; }

    setPrescriptionForm((prev) => ({
      ...prev,
      medicine: "",
      dosage: "",
      duration: ""
    }));
    showNotice(
      editingPrescriptionId
        ? `Prescription updated for ${selectedPatient.name}.`
        : `Prescription created for ${selectedPatient.name}.`
    );
    setEditingPrescriptionId("");
  };

  const editPrescription = (entry) => {
    const selectedPatient = PATIENTS.find((patient) => patient.name === entry.patientName);
    setEditingPrescriptionId(entry.id);
    setPrescriptionForm({
      patientId: selectedPatient ? selectedPatient.id : "",
      medicine: entry.medicine,
      dosage: entry.dosage,
      duration: entry.duration,
      sendToPatient: entry.sentTo.includes("Patient"),
      sendToPharmacist: entry.sentTo.includes("Pharmacist")
    });
    navigateToTab("prescriptions", "prescriptions-edit");
  };

  return (
    <section className="admin-erp-shell">
      <aside className="admin-left-panel">
        <nav className="erp-side-nav admin-erp-side-nav">
          {TABS.map((group) => (
            <div key={group.key} className="erp-nav-group admin-erp-nav-group">
              <button
                type="button"
                className="erp-group-btn admin-erp-group-btn"
                onClick={() => handleMainNavClick(group)}
                aria-expanded={openGroups[group.key]}
              >
                <span className="menu-label">
                  {group.label}
                </span>
                <span aria-hidden="true">{openGroups[group.key] ? "▼" : "▶"}</span>
              </button>

              {openGroups[group.key] ? (
                <div className="erp-group-items admin-erp-group-items">
                  {group.items.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={activeSubNavKey === tab.key ? "active" : ""}
                      onClick={() => handleSubNavClick(tab)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </nav>
      </aside>

      <div className="admin-main-area">
        <header className="admin-title-row">
          <h2>{activeTabLabel}</h2>
        </header>

        {uiNotice ? <p className="admin-notice">{uiNotice}</p> : null}

        {activeTab !== "dashboard" ? (
          <div className="erp-stats-grid doctor-stats">
            <article className="erp-stat-card">
              <h4>Today's Appointments</h4>
              <p>{upcomingAppointments.length}</p>
              <span>Including pending requests</span>
            </article>
            <article className="erp-stat-card">
              <h4>Total Patients</h4>
              <p>{PATIENTS.length}</p>
              <span>Active under care</span>
            </article>
            <article className="erp-stat-card">
              <h4>Consultations This Week</h4>
              <p>{consultationLogs.length}</p>
              <span>Video and chat combined</span>
            </article>
            <article className="erp-stat-card">
              <h4>Pending Notifications</h4>
              <p>{unreadNotifications.length}</p>
              <span>Needs your attention</span>
            </article>
          </div>
        ) : null}

        {activeTab === "dashboard" ? (
          <section className="erp-panel patient-home-panel">
            {isSubSectionVisible(["dashboard-total-patients"]) ? (
              <>
                <h3 className="patient-welcome">Welcome {profileForm.fullName}</h3>

                <div className="patient-home-grid">
                  {doctorHomeCards.map((card) => (
                    <button
                      key={`${card.key}-${card.label}`}
                      type="button"
                      className="patient-home-card"
                      onClick={() => navigateToTab(card.key)}
                    >
                      <div className="patient-card-content">
                        <p className="patient-card-label">{card.label}</p>
                        <p className="patient-card-value">{card.value}</p>
                        <p className="patient-card-detail">{card.detail}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {isSubSectionVisible(["dashboard-appointments-count"]) ? (
              <div className="quick-section">
                <h4>Dashboard Statistics</h4>
                <div className="erp-stats-grid doctor-stats">
                  <article className="erp-stat-card">
                    <h4>Upcoming</h4>
                    <p>{upcomingAppointments.length}</p>
                    <span>Confirmed and requested</span>
                  </article>
                  <article className="erp-stat-card">
                    <h4>Completed</h4>
                    <p>{pastAppointments.filter((row) => row.status === "Completed").length}</p>
                    <span>Finished consultations</span>
                  </article>
                  <article className="erp-stat-card">
                    <h4>Patients</h4>
                    <p>{PATIENTS.length}</p>
                    <span>Tracked this period</span>
                  </article>
                  <article className="erp-stat-card">
                    <h4>Unread Alerts</h4>
                    <p>{unreadNotifications.length}</p>
                    <span>Needs attention</span>
                  </article>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "appointments" ? (
          <section className="erp-panel">
            <h3>Appointment Management</h3>
            <p>View upcoming and past appointments and handle requests.</p>

            <div className="doctor-split-grid">
              {isSubSectionVisible(["appointments-upcoming", "appointments-requests"]) ? (
              <article className="quick-section">
                <h4>Upcoming Appointments</h4>
                <div className="table-wrap">
                  <table className="erp-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Time</th>
                        <th>Patient</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcomingAppointments.map((row) => (
                        <tr key={row.id}>
                          <td>{row.date}</td>
                          <td>{row.time}</td>
                          <td>{row.patientName}</td>
                          <td>{row.type}</td>
                          <td>{row.status}</td>
                          <td>
                            {row.status === "Requested" ? (
                              <div className="table-actions">
                                <button type="button" onClick={() => updateAppointmentStatus(row.id, "Confirmed")}>
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => updateAppointmentStatus(row.id, "Rejected")}
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => updateAppointmentStatus(row.id, "Completed")}>
                                Mark Done
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
              ) : null}

              {isSubSectionVisible(["appointments-past"]) ? (
              <article className="quick-section">
                <h4>Past / History</h4>
                <div className="table-wrap">
                  <table className="erp-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Time</th>
                        <th>Patient</th>
                        <th>Type</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pastAppointments.map((row) => (
                        <tr key={row.id}>
                          <td>{row.date}</td>
                          <td>{row.time}</td>
                          <td>{row.patientName}</td>
                          <td>{row.type}</td>
                          <td>{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
              ) : null}
            </div>

            {isSubSectionVisible(["appointments-schedule"]) ? (
            <div className="quick-section">
              <h4>Manage Schedule</h4>
              <div className="erp-form-grid">
                <label>
                  Date
                  <input
                    type="date"
                    value={scheduleForm.date}
                    onChange={(event) => setScheduleForm((prev) => ({ ...prev, date: event.target.value }))}
                  />
                </label>
                <label>
                  Time
                  <input
                    type="time"
                    value={scheduleForm.time}
                    onChange={(event) => setScheduleForm((prev) => ({ ...prev, time: event.target.value }))}
                  />
                </label>
                <label>
                  Reason
                  <input
                    value={scheduleForm.reason}
                    onChange={(event) => setScheduleForm((prev) => ({ ...prev, reason: event.target.value }))}
                    placeholder="Leave, meeting, blocked slot"
                  />
                </label>
              </div>
              <button className="erp-primary-btn" type="button" onClick={addScheduleBlock}>
                Add Schedule Block
              </button>

              <div className="table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Reason</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scheduleBlocks.length > 0 ? (
                      scheduleBlocks.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.date}</td>
                          <td>{entry.time}</td>
                          <td>{entry.reason}</td>
                          <td>
                            <button type="button" onClick={() => removeScheduleBlock(entry.id)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="4">No custom schedule blocks yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            ) : null}

          </section>
        ) : null}

        {activeTab === "availability" ? (
          <section className="erp-panel">
            <h3>Availability Settings</h3>
            <p>Set working hours and manage consultation slots.</p>

            {isSubSectionVisible(["availability-working-hours"]) ? (
            <div className="quick-section">
              <h4>Set Working Hours</h4>
              <div className="erp-form-grid">
                <label>
                  Monday
                  <input name="monday" value={availability.monday} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Tuesday
                  <input name="tuesday" value={availability.tuesday} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Wednesday
                  <input name="wednesday" value={availability.wednesday} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Thursday
                  <input name="thursday" value={availability.thursday} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Friday
                  <input name="friday" value={availability.friday} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Saturday
                  <input name="saturday" value={availability.saturday} onChange={handleAvailabilityChange} />
                </label>
              </div>
            </div>
            ) : null}

            {isSubSectionVisible(["availability-manage-slots"]) ? (
            <div className="quick-section">
              <h4>Manage Slots</h4>
              <div className="erp-form-grid">
                <label>
                  Slot Duration
                  <input name="slotDuration" value={availability.slotDuration} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Max Slots Per Hour
                  <input name="maxSlotsPerHour" value={availability.maxSlotsPerHour} onChange={handleAvailabilityChange} />
                </label>
                <label>
                  Break Window
                  <input name="breakWindow" value={availability.breakWindow} onChange={handleAvailabilityChange} />
                </label>
              </div>
            </div>
            ) : null}

            <button className="erp-primary-btn" type="button" onClick={saveAvailabilitySettings}>
              Save Availability Settings
            </button>
            <div className="table-wrap">
              <table className="erp-table">
                <thead><tr><th>Day</th><th>Hours</th><th>Action</th></tr></thead>
                <tbody>{availabilityRows.map((row) => <tr key={row.id}><td>{row.day_of_week}</td><td>{String(row.start_time).slice(0, 5)} - {String(row.end_time).slice(0, 5)}</td><td><button type="button" className="danger" onClick={() => removeAvailability(row.id)}>Delete</button></td></tr>)}</tbody>
              </table>
            </div>
          </section>
        ) : null}

        {activeTab === "interaction" ? (
          <section className="erp-panel">
            <h3>Patient Interaction</h3>
            <p>View patient details, run virtual consultations, and communicate with patients.</p>

            {isSubSectionVisible(["interaction-details", "interaction-virtual"]) ? (
            <div className="users-heading-row">
              <h4>Patients</h4>
              <input
                type="text"
                placeholder="Search by patient name, history, age"
                value={patientSearch}
                onChange={(event) => setPatientSearch(event.target.value)}
              />
            </div>
            ) : null}

            {isSubSectionVisible(["interaction-details", "interaction-virtual"]) ? (
            <div className="doctor-cards-grid">
              {filteredPatients.map((patient) => (
                <article key={patient.id} className="doctor-card">
                  <h4>{patient.name}</h4>
                  <p>Age: {patient.age}</p>
                  <p>History: {patient.history}</p>
                  <p>Last visit: {patient.lastVisit}</p>
                  <div className="table-actions">
                    <button type="button" onClick={() => startPatientCommunication(patient.name, "Video consultation")}>
                      Start Video Consultation
                    </button>
                    <button type="button" onClick={() => startPatientCommunication(patient.name, "Chat")}>
                      Open Chat
                    </button>
                  </div>
                </article>
              ))}
            </div>
            ) : null}

            {isSubSectionVisible(["interaction-chat"]) ? (
              <div className="quick-section">
                <h4>Chat / Communication</h4>
                <div className="erp-form-grid">
                  <label>
                    Patient
                    <select value={selectedPatientId} onChange={(event) => setSelectedPatientId(event.target.value)}>
                      {PATIENTS.map((patient) => (
                        <option key={patient.id} value={patient.id}>{patient.name}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ gridColumn: "1 / -1" }}>
                    Message
                    <input
                      value={messageDraft}
                      onChange={(event) => setMessageDraft(event.target.value)}
                      placeholder="Type message for selected patient"
                    />
                  </label>
                </div>
                <button className="erp-primary-btn" type="button" onClick={sendDoctorMessage}>Send Message</button>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "records" ? (
          <section className="erp-panel">
            <h3>Medical Records Management</h3>
            <p>Access and update diagnosis, symptoms, and notes for each patient.</p>

            {isSubSectionVisible(["records-history"]) ? (
            <div className="quick-section">
              <h4>View Patient History</h4>
              <div className="table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Age</th>
                      <th>History</th>
                      <th>Last Visit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PATIENTS.map((patient) => (
                      <tr key={patient.id}>
                        <td>{patient.name}</td>
                        <td>{patient.age}</td>
                        <td>{patient.history}</td>
                        <td>{patient.lastVisit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            ) : null}

            {isSubSectionVisible(["records-diagnosis", "records-notes"]) ? (
            <div className="erp-form-grid">
              <label>
                Select Patient
                <select name="patientId" value={recordForm.patientId} onChange={handleRecordChange}>
                  {PATIENTS.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </select>
              </label>
              {isSubSectionVisible(["records-diagnosis"]) ? (
              <label>
                Diagnosis
                <input
                  name="diagnosis"
                  value={recordForm.diagnosis}
                  onChange={handleRecordChange}
                  placeholder="Type diagnosis"
                />
              </label>
              ) : null}
              {isSubSectionVisible(["records-diagnosis"]) ? (
              <label>
                Symptoms
                <input
                  name="symptoms"
                  value={recordForm.symptoms}
                  onChange={handleRecordChange}
                  placeholder="Type symptoms"
                />
              </label>
              ) : null}
            </div>
            ) : null}
            {isSubSectionVisible(["records-notes", "records-diagnosis"]) ? (
            <label className="doctor-notes-label">
              Notes
              <textarea
                name="notes"
                value={recordForm.notes}
                onChange={handleRecordChange}
                placeholder="Add consultation notes"
              />
            </label>
            ) : null}
            {isSubSectionVisible(["records-diagnosis", "records-notes"]) ? (
            <button className="erp-primary-btn" type="button" onClick={saveMedicalRecord}>
              Update Patient Record
            </button>
            ) : null}

            {isSubSectionVisible(["records-notes"]) ? (
            <div className="quick-section">
              <h4>Quick Notes</h4>
              <p>Use this section to capture short consultation notes quickly.</p>
            </div>
            ) : null}

            {isSubSectionVisible(["records-files"]) ? (
            <div className="quick-section">
              <h4>Upload Patient Files</h4>
              <div className="erp-form-grid">
                <label>
                  Select Patient
                  <select value={fileUploadPatientId} onChange={(event) => setFileUploadPatientId(event.target.value)}>
                    {PATIENTS.map((patient) => (
                      <option key={patient.id} value={patient.id}>
                        {patient.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ gridColumn: "1 / -1" }}>
                  Choose File(s)
                  <input
                    key={fileInputKey}
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.txt"
                    onChange={(event) => setPendingPatientFiles(Array.from(event.target.files || []))}
                  />
                </label>
              </div>
              <button className="erp-primary-btn" type="button" onClick={uploadPatientFiles}>
                Upload Files
              </button>

              <div className="users-heading-row uploaded-files-heading-row">
                <h4>Uploaded Files</h4>
                <input
                  type="text"
                  value={uploadedFileSearch}
                  onChange={(event) => setUploadedFileSearch(event.target.value)}
                  placeholder="Filter uploaded files by patient name"
                />
              </div>

              <div className="table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Uploaded At</th>
                      <th>Patient</th>
                      <th>File</th>
                      <th>Type</th>
                      <th>Size</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUploadedPatientFiles.length > 0 ? (
                      filteredUploadedPatientFiles.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.uploadedAt}</td>
                          <td>{entry.patientName}</td>
                          <td>{entry.fileName}</td>
                          <td>{entry.fileType}</td>
                          <td>{formatFileSize(entry.fileSize || 0)}</td>
                          <td>
                            <div className="table-actions">
                              <button
                                type="button"
                                onClick={() => setPreviewFile(entry)}
                                disabled={!isPreviewableFile(entry)}
                              >
                                Preview
                              </button>
                              <button type="button" onClick={() => downloadUploadedFile(entry)}>
                                Download
                              </button>
                              <button type="button" className="danger" onClick={() => deleteUploadedFile(entry.id)}>
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="6">
                          {uploadedPatientFiles.length > 0
                            ? "No files match the patient name filter."
                            : "No uploaded files yet."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            ) : null}

            {isSubSectionVisible(["records-diagnosis", "records-notes"]) ? (
            <div className="quick-section">
              <h4>Saved Record Updates</h4>
              <div className="table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Updated At</th>
                      <th>Patient</th>
                      <th>Diagnosis</th>
                      <th>Symptoms</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {medicalRecords.length > 0 ? (
                      medicalRecords.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.updatedAt}</td>
                          <td>{entry.patient}</td>
                          <td>{entry.diagnosis}</td>
                          <td>{entry.symptoms}</td>
                          <td>{entry.notes}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="5">No record updates saved yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "prescriptions" ? (
          <section className="erp-panel">
            <h3>Prescription Management</h3>
            <p>Create digital prescriptions and send to patient and pharmacist.</p>

            {isSubSectionVisible(["prescriptions-create", "prescriptions-send", "prescriptions-edit"]) ? (
            <div className="erp-form-grid">
              <label>
                Patient
                <select name="patientId" value={prescriptionForm.patientId} onChange={handlePrescriptionChange}>
                  {PATIENTS.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Medicine
                <input
                  name="medicine"
                  value={prescriptionForm.medicine}
                  onChange={handlePrescriptionChange}
                  placeholder="Medicine name"
                />
              </label>
              <label>
                Dosage
                <input
                  name="dosage"
                  value={prescriptionForm.dosage}
                  onChange={handlePrescriptionChange}
                  placeholder="e.g. Once daily"
                />
              </label>
              <label>
                Duration
                <input
                  name="duration"
                  value={prescriptionForm.duration}
                  onChange={handlePrescriptionChange}
                  placeholder="e.g. 30 days"
                />
              </label>
            </div>
            ) : null}

            {isSubSectionVisible(["prescriptions-send", "prescriptions-create", "prescriptions-edit"]) ? (
            <div className="feature-grid doctor-send-grid">
              <label>
                <input
                  name="sendToPatient"
                  type="checkbox"
                  checked={prescriptionForm.sendToPatient}
                  onChange={handlePrescriptionChange}
                />
                Send to Patient
              </label>
              <label>
                <input
                  name="sendToPharmacist"
                  type="checkbox"
                  checked={prescriptionForm.sendToPharmacist}
                  onChange={handlePrescriptionChange}
                />
                Send to Pharmacist
              </label>
            </div>
            ) : null}

            {isSubSectionVisible(["prescriptions-create", "prescriptions-send", "prescriptions-edit"]) ? (
                                <button className="erp-primary-btn" type="button" onClick={createPrescriptionRecord}>
              {editingPrescriptionId ? "Save Prescription Changes" : "Create and Send Prescription"}
            </button>
            ) : null}

            {isSubSectionVisible(["prescriptions-edit"]) ? (
            <div className="quick-section">
              <h4>Saved Prescriptions</h4>
              <div className="table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Created At</th>
                      <th>Patient</th>
                      <th>Medicine</th>
                      <th>Dosage</th>
                      <th>Duration</th>
                      <th>Sent To</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doctorPrescriptions.length > 0 ? (
                      doctorPrescriptions.map((entry) => (
                        <tr key={entry.id}>
                          <td>{entry.createdAt}</td>
                          <td>{entry.patientName}</td>
                          <td>{entry.medicine}</td>
                          <td>{entry.dosage}</td>
                          <td>{entry.duration}</td>
                          <td>{entry.sentTo || "Not selected"}</td>
                          <td>
                            <button type="button" onClick={() => editPrescription(entry)}>
                              Edit
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan="7">No prescriptions saved yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "reports" ? (
          <section className="erp-panel">
            <h3>Reports & Tracking</h3>
            <p>Track patients handled, consultation history, and treatment records.</p>

            {isSubSectionVisible(["reports-performance-stats"]) ? (
            <div className="erp-stats-grid doctor-stats-3">
              <article className="erp-stat-card">
                <h4>Patients Handled (Month)</h4>
                <p>94</p>
                <span>+11% from last month</span>
              </article>
              <article className="erp-stat-card">
                <h4>Total Consultations</h4>
                <p>212</p>
                <span>Video + chat combined</span>
              </article>
              <article className="erp-stat-card">
                <h4>Ongoing Treatments</h4>
                <p>38</p>
                <span>Currently monitored</span>
              </article>
            </div>
            ) : null}

            {isSubSectionVisible(["reports-consultation-history"]) ? (
            <div className="table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Patient</th>
                    <th>Consultation Mode</th>
                    <th>Treatment Note</th>
                  </tr>
                </thead>
                <tbody>
                  {consultationLogs.map((row) => (
                    <tr key={`${row.date}-${row.patient}`}>
                      <td>{row.date}</td>
                      <td>{row.patient}</td>
                      <td>{row.mode}</td>
                      <td>{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "notifications" ? (
          <section className="erp-panel">
            <h3>Notifications</h3>
            <p>Get alerts for appointments and patient messages.</p>
            <ul className="alert-list">
              {notifications.length > 0 ? (
                notifications.map((item) => (
                  <li key={item.id}>
                    {item.text}
                    {readNotificationIds.includes(item.id) ? " (read)" : ""}
                  </li>
                ))
              ) : (
                <li>No notifications.</li>
              )}
            </ul>
            <div className="inline-actions">
              <button type="button" onClick={() => handleNotificationsAction("mark-read")}>
                Mark All as Read
              </button>
              <button type="button" onClick={() => handleNotificationsAction("open-messages")}>
                {showMessagesPanel ? "Hide Messages" : "Open Messages"}
              </button>
            </div>

            {showMessagesPanel ? (
              <div className="quick-section">
                <h4>Messages</h4>
                <div className="erp-form-grid">
                  <label>
                    Patient
                    <select
                      value={selectedPatientId}
                      onChange={(event) => setSelectedPatientId(event.target.value)}
                    >
                      {PATIENTS.map((patient) => (
                        <option key={patient.id} value={patient.id}>
                          {patient.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ gridColumn: "1 / -1" }}>
                    Message
                    <input
                      value={messageDraft}
                      onChange={(event) => setMessageDraft(event.target.value)}
                      placeholder="Type a message to patient"
                    />
                  </label>
                </div>
                <button className="erp-primary-btn" type="button" onClick={sendDoctorMessage}>
                  Send Message
                </button>

                <div className="table-wrap">
                  <table className="erp-table">
                    <thead>
                      <tr>
                        <th>Sent At</th>
                        <th>Patient</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doctorMessages.length > 0 ? (
                        doctorMessages.map((entry) => (
                          <tr key={entry.id}>
                            <td>{entry.sentAt || entry.created_at}</td>
                            <td>{entry.patientName || entry.sender_name}</td>
                            <td>{entry.body || entry.message}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan="3">No messages sent yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeTab === "profile" ? (
          <section className="erp-panel">
            <h3>Profile</h3>
            <p>View and manage professional profile details.</p>

            {!isEditingProfile ? (
              <>
                <div className="erp-form-grid">
                  <label>
                    Full Name
                    <input name="fullName" value={profileForm.fullName} readOnly />
                  </label>
                  <label>
                    Specialization
                    <input name="specialization" value={profileForm.specialization} readOnly />
                  </label>
                  <label>
                    Experience
                    <input name="experience" value={profileForm.experience} readOnly />
                  </label>
                  <label>
                    Email
                    <input name="email" value={profileForm.email} readOnly />
                  </label>
                  <label>
                    Phone
                    <input name="phone" value={profileForm.phone} readOnly />
                  </label>
                  <label>
                    Department
                    <input name="department" value={profileForm.department} readOnly />
                  </label>
                  <label style={{ gridColumn: "1 / -1" }}>
                    Bio
                    <input name="bio" value={profileForm.bio} readOnly />
                  </label>
                </div>
              </>
            ) : (
              <>
                <div className="erp-form-grid">
                  <label>
                    Full Name
                    <input name="fullName" value={profileDraft.fullName} onChange={handleProfileChange} />
                  </label>
                  <label>
                    Specialization
                    <input name="specialization" value={profileDraft.specialization} onChange={handleProfileChange} />
                  </label>
                  <label>
                    Experience
                    <input name="experience" value={profileDraft.experience} onChange={handleProfileChange} />
                  </label>
                  <label>
                    Email
                    <input name="email" value={profileDraft.email} onChange={handleProfileChange} />
                  </label>
                  <label>
                    Phone
                    <input name="phone" value={profileDraft.phone} onChange={handleProfileChange} />
                  </label>
                  <label>
                    Department
                    <input name="department" value={profileDraft.department} onChange={handleProfileChange} />
                  </label>
                  <label style={{ gridColumn: "1 / -1" }}>
                    Bio
                    <input name="bio" value={profileDraft.bio} onChange={handleProfileChange} />
                  </label>
                </div>

                <div className="inline-actions">
                  <button type="button" onClick={cancelProfileEdit}>Cancel</button>
                  <button className="erp-primary-btn" type="button" onClick={saveDoctorProfile}>
                    Save Profile
                  </button>
                </div>
              </>
            )}
          </section>
        ) : null}
      </div>

      {consultationModal.open ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card consultation-modal">
            <div className="consultation-modal-head">
              <h3>Start {consultationModal.mode}</h3>
              <span className="consultation-patient-pill">Patient: {consultationModal.patientName}</span>
            </div>
            <p className="consultation-modal-subtitle">Add a short reason so this session is clearly documented.</p>

            <label className="doctor-notes-label">
              Consultation Reason / Notes
              <textarea
                className="consultation-textarea"
                value={consultationModal.note}
                onChange={(event) =>
                  setConsultationModal((prev) => ({ ...prev, note: event.target.value }))
                }
                placeholder="Add reason for starting this consultation"
              />
            </label>

            <div className="modal-actions">
              <button type="button" onClick={closeConsultationModal}>Cancel</button>
              <button className="erp-primary-btn" type="button" onClick={submitConsultationStart}>
                Start Session
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeConsultationId ? (
        <ConsultationRoom
          consultationId={activeConsultationId}
          partnerName={consultationModal.patientName || "Patient"}
          role="doctor"
          mode={consultationModal.mode || "Video"}
          initialNotes={consultationModal.note}
          onClose={() => setActiveConsultationId("")}
          onConsultationEnded={() => {
            setActiveConsultationId("");
            showNotice("Consultation session concluded.");
          }}
        />
      ) : null}

      {previewFile ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3>File Preview</h3>
            <p>
              <strong>{previewFile.fileName}</strong>
            </p>
            <div className="file-preview-body">
              {(previewFile.fileType || "").toLowerCase().startsWith("image/") ? (
                <p>Binary preview is unavailable because file storage is not configured.</p>
              ) : isPreviewableFile(previewFile) ? (
                <p>Binary preview is unavailable because file storage is not configured.</p>
              ) : (
                <p>Preview not available for this file type.</p>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" onClick={() => setPreviewFile(null)}>Close</button>
              <button className="erp-primary-btn" type="button" onClick={() => downloadUploadedFile(previewFile)}>
                Download
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default DoctorModule;
