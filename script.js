const API_BASE_URL = "http://localhost:8080/api";
let devices = [];

const deviceList = document.querySelector("#device-list");
const deviceCount = document.querySelector("#device-count");
const privacyToggle = document.querySelector("#privacy-toggle");
const notificationToggle = document.querySelector("#notification-toggle");
const simulateAllButton = document.querySelector("#simulate-all");
const notification = document.querySelector("#notification");
const dashboardStatus = document.querySelector(".header-status");
let notificationTimer;
let activityEventSource;

async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, options);

    let responseBody = null;
    const responseText = await response.text();

    if (responseText) {
        try {
            responseBody = JSON.parse(responseText);
        } catch (error) {
            throw new Error("The server returned an invalid response.");
        }
    }

    if (!response.ok) {
        const message = responseBody?.detail || responseBody?.message ||
            `Request failed with status ${response.status}`;
        throw new Error(message);
    }

    return responseBody;
}

async function loadSettings() {
    try {
        const settings = await apiRequest("/settings");
        privacyToggle.checked = settings.showLastActive;
        notificationToggle.checked = settings.notificationsEnabled;
    } catch (error) {
        showNotification(`Could not load settings: ${error.message}`);
    }
}

async function loadDevices() {
    try {
        const backendDevices = await apiRequest("/devices");
        devices = backendDevices.map((device) => ({
            id: device.id,
            name: device.name,
            type: `${device.deviceType} · ${device.operatingSystem}`,
            icon: device.name.charAt(0).toUpperCase(),
            realSource: device.id === "windows-laptop",
            lastActive: device.latestActivity ? new Date(device.latestActivity) : null,
            currentlyActive: false
        }));
        renderDevices();
    } catch (error) {
        showNotification(`Could not load devices: ${error.message}`);
        deviceCount.textContent = "0";
        deviceList.innerHTML = `
            <div class="activity-box">Unable to load devices from the backend.</div>
        `;
    }
}

function formatActivityTime(date) {
    return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short"
    }).format(date);
}

function renderDevices() {
    deviceCount.textContent = devices.length;

    deviceList.innerHTML = devices.map((device) => {
        let activityContent;

        if (!privacyToggle.checked) {
            activityContent = `
                <div class="activity-label inactive">Activity hidden</div>
                <div class="activity-time">Your activity is not visible.</div>
            `;
        } else if (device.currentlyActive) {
            activityContent = `
                <div class="activity-label">Currently Active</div>
                <div class="activity-time">Foreground activity detected now</div>
            `;
        } else {
            activityContent = `
                <div class="activity-label inactive">Last Active</div>
                <div class="activity-time">${device.lastActive
                    ? formatActivityTime(device.lastActive)
                    : "Activity not available"}</div>
            `;
        }

        return `
            <article class="device-card" data-device-id="${device.id}">
                <div class="device-card-top">
                    <div class="device-icon" aria-hidden="true">${device.icon}</div>
                    <div>
                        <h3 class="device-name">${device.name}</h3>
                        <p class="device-type">${device.type}</p>
                        <p class="device-source">${device.realSource
                            ? "Companion observed"
                            : "Demo / simulated"}</p>
                    </div>
                </div>
                <div class="activity-box">${activityContent}</div>
                ${device.realSource ? "" : `
                    <button class="device-action" type="button" data-device-id="${device.id}">
                        Mark demo activity
                    </button>
                `}
            </article>
        `;
    }).join("");
}

function showNotification(message) {
    if (!notificationToggle.checked) {
        return;
    }

    window.clearTimeout(notificationTimer);
    notification.textContent = message;
    notification.classList.add("visible");
    notificationTimer = window.setTimeout(() => {
        notification.classList.remove("visible");
    }, 2800);
}

async function recordActivity(device) {
    try {
        await apiRequest(`/devices/${encodeURIComponent(device.id)}/activity/simulated`, {
            method: "POST"
        });
        await loadDevices();
        if (privacyToggle.checked) {
            showNotification(`Demo activity recorded for ${device.name}.`);
        }
    } catch (error) {
        if (privacyToggle.checked) {
            showNotification(`Could not record demo activity for ${device.name}: ${error.message}`);
        }
    }
}

deviceList.addEventListener("click", (event) => {
    const button = event.target.closest(".device-action");
    if (!button) {
        return;
    }

    const device = devices.find((item) => item.id === button.dataset.deviceId);
    if (device) {
        recordActivity(device);
    }
});

privacyToggle.addEventListener("change", async () => {
    const showLastActive = privacyToggle.checked;
    privacyToggle.disabled = true;

    try {
        const settings = await apiRequest("/settings/privacy", {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ showLastActive })
        });

        privacyToggle.checked = settings.showLastActive;
        await loadDevices();
        showNotification(settings.showLastActive
            ? "Last active activity is now visible."
            : "Last active activity is now hidden.");
    } catch (error) {
        await loadSettings();
        await loadDevices();
        showNotification(`Could not update privacy setting: ${error.message}`);
    } finally {
        privacyToggle.disabled = false;
    }
});

simulateAllButton.addEventListener("click", () => {
    recordAllActivity();
});

async function recordAllActivity() {
    const demoDevices = devices.filter((device) => !device.realSource);
    const results = await Promise.allSettled(demoDevices.map((device) =>
        apiRequest(`/devices/${encodeURIComponent(device.id)}/activity/simulated`, {
            method: "POST"
        })
    ));

    await loadDevices();

    const failures = results
        .map((result, index) => ({ result, device: demoDevices[index] }))
        .filter(({ result }) => result.status === "rejected");

    if (failures.length === 0) {
        if (privacyToggle.checked) {
            showNotification("Demo activity recorded for simulated devices.");
        }
    } else {
        const names = failures.map(({ device }) => device.name).join(", ");
        if (privacyToggle.checked) {
            showNotification(`Demo activity partly failed for: ${names}`);
        }
    }
}

notificationToggle.addEventListener("change", async () => {
    const enabled = notificationToggle.checked;
    notificationToggle.disabled = true;

    try {
        const settings = await apiRequest("/settings/notifications", {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ enabled })
        });
        notificationToggle.checked = settings.notificationsEnabled;
        if (!notificationToggle.checked) {
            notification.classList.remove("visible");
        }
    } catch (error) {
        await loadSettings();
        showNotification(`Could not update notifications: ${error.message}`);
    } finally {
        notificationToggle.disabled = false;
    }
});

async function initializeDashboard() {
    await Promise.all([loadSettings(), loadDevices()]);
    connectActivityEvents();
}

function setConnectionStatus(status) {
    if (!dashboardStatus) {
        return;
    }

    dashboardStatus.innerHTML = `
        <span class="status-dot" aria-hidden="true"></span>
        <span>${status}</span>
    `;
}

function connectActivityEvents() {
    if (activityEventSource) {
        activityEventSource.close();
    }

    activityEventSource = new EventSource(`${API_BASE_URL}/devices/events`);
    activityEventSource.onopen = () => setConnectionStatus("Connected");

    activityEventSource.addEventListener("device-activity", (event) => {
        const activity = JSON.parse(event.data);

        if (!privacyToggle.checked) {
            return;
        }

        const device = devices.find((item) => item.id === activity.deviceId);
        if (!device) {
            loadDevices();
            return;
        }

        if (activity.latestActivity) {
            device.lastActive = new Date(activity.latestActivity);
            device.currentlyActive = true;
            window.setTimeout(() => {
                if (devices.includes(device)) {
                    device.currentlyActive = false;
                    renderDevices();
                }
            }, 5000);
        }
        renderDevices();

        if (activity.source === "SIMULATED") {
            showNotification(`Demo activity detected for ${device.name}.`);
        } else if (activity.source === "SIMULATED_AUTOMATIC") {
            showNotification(`Automatic demo activity detected for ${device.name}.`);
        } else if (activity.source === "COMPANION") {
            showNotification("WhatsApp Desktop foreground observed.");
        }
    });

    activityEventSource.onerror = () => setConnectionStatus("Reconnecting");

    window.addEventListener("offline", () => setConnectionStatus("Offline"));
    window.addEventListener("online", () => setConnectionStatus("Reconnecting"));
}

initializeDashboard();
