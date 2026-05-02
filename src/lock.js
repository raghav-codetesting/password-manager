if (!window.ipc) {
    const ipc = window.ipc;
}

const title = document.getElementById("title");
const pinInput = document.getElementById("pinInput");
const confirmPinInput = document.getElementById("confirmPinInput");
const actionBtn = document.getElementById("actionBtn");

let isFirstTime = false;

// 🔍 Check if PIN exists
(async () => {
    const hasPin = await ipc.invoke("has-pin");

    if (!hasPin) {
        isFirstTime = true;
        title.textContent = "Create PIN";
        actionBtn.textContent = "Set PIN";
        confirmPinInput.style.display = "block";
    } else {
        title.textContent = "Enter PIN";
        actionBtn.textContent = "Unlock";
    }
})();

// 🔐 Handle button click
actionBtn.addEventListener("click", async () => {
    const pin = pinInput.value;

    if (!pin) return alert("Enter a PIN");

    if (isFirstTime) {
        const confirmPin = confirmPinInput.value;

        if (pin !== confirmPin) {
            return alert("PINs do not match");
        }

        await ipc.invoke("set-pin", pin);
        alert("PIN set successfully!");

        ipc.send("unlock-success");
        ipcRenderer.send('close-window');

    } else {
        const valid = await ipc.invoke("verify-pin", pin);

        if (valid) {
            ipc.send("unlock-success");
            ipcRenderer.send('close-window');
        } else {
            alert("Incorrect PIN");
        }
    }
});