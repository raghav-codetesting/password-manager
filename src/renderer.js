if (!window.ipc) {
    const ipc = window.ipc;
}

async function searchPasswords() {
    console.log('searchPasswords called');
    const search = document.getElementById('search').value.toLowerCase();
    const list = document.getElementById('passwordList');
    list.innerHTML = '';

    // Get passwords from main process
    const passwords = await ipc.invoke('get-passwords');
    console.log('Passwords received from main:', passwords);

    // Filter and display
    const filtered = passwords.filter(p => p.service.toLowerCase().includes(search));
    console.log('Filtered passwords:', filtered);
    filtered.forEach(p => {
        const listItem = document.createElement('li');
        listItem.textContent = `${p.service}: ${p.password}`;
        list.appendChild(listItem);
    });
}

document.getElementById('addPasswordButton').addEventListener('click', () => {
    console.log('Add password button clicked');
    const service = document.getElementById('service').value;
    const url = document.getElementById('url').value;
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    console.log('Service:', service, 'Password:', password);

    if (service && password) {
        console.log('Sending add-password IPC event');
        ipc.send('add-password', { service, username, password, url });
    } else {
        console.log('Service or password is empty');
    }
});

ipc.on('passwords-updated', () => {
    console.log('passwords-updated event received');
    searchPasswords();
});

document.getElementById('search').addEventListener('keyup', searchPasswords);

// Initialize the list of passwords when the page loads
searchPasswords();

const exportBtn = document.getElementById("exportButton");
const importBtn = document.getElementById("importButton");
const importFile = document.getElementById("importFile");

// EXPORT
exportBtn.addEventListener("click", async () => {
    const data = await ipc.invoke("export-passwords");
    const format = document.getElementById("exportFormat").value;

    let csv = "";

    if (format === "simple") {
        csv = "service,password\n";
        data.forEach(p => {
            csv += `${p.service},${p.password}\n`;
        });
    }

    else if (format === "chrome") {
        csv = "name,url,username,password\n";

        data.forEach(p => {
            csv += `${p.service},${p.url},${p.username},${p.password}\n`;
        });
    }

    else if (format === "firefox") {
        csv = "\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\",\"timeCreated\",\"timeLastUsed\",\"timePasswordChanged\"\n";
        data.forEach(p => {
            csv += `\"${p.url || ""}\",\"${p.username || ""}\",\"${p.password}\",\"\",\"\",\"\",\"\",\"\",\"\"\n`;
        });
    }

    const blob = new Blob([csv], { type: "text/csv" });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `passwords_${format}.csv`;
    a.click();

    URL.revokeObjectURL(url);
});

importBtn.addEventListener("click", () => {
    console.log("Import button clicked");
    importFile.click();
});

// IMPORT
importFile.addEventListener("change", async (event) => {
    console.log("File selected", event.target.files);

    const file = event.target.files[0];
    if (!file) {
        console.log("No file selected");
        return;
    }

    const text = await file.text();
    console.log("File content:", text);

    const lines = text.split("\n").filter(line => line.trim() !== "");
    console.log("Parsed lines:", lines);

    const passwords = lines.slice(1).map(line => {
        const [service, password] = line.split(",");
        return { service, password };
    });

    console.log("Parsed passwords:", passwords);

    await ipc.invoke("import-passwords", passwords);

    alert("Passwords imported successfully!");
    searchPasswords();
});

importFile.addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const text = await file.text();
    const data = JSON.parse(text);

    await ipc.invoke("import-passwords", data);

    alert("Passwords imported successfully!");
    searchPasswords(); // refresh UI
});