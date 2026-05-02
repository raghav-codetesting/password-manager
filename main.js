const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const { access, constants } = require('fs').promises;
const crypto = require('crypto');
const fernet = require('fernet');

// Function to ensure the directory and file exist
async function ensureFileExists(filePath) {
  try {
    await access(filePath);
  } catch (error) {
    // Create the directory if it doesn't exist
    const directory = path.dirname(filePath);
    await fs.mkdir(directory, { recursive: true });
    // Create the file if it doesn't exist
    await fs.writeFile(filePath, '');
  }
}

// Path to the files
const PASSWORD_FILE = path.join(__dirname, 'passwords.json');
const KEYS_FILE = path.join(__dirname, 'keys.json');
ensureFileExists(KEYS_FILE);
ensureFileExists(PASSWORD_FILE);

// KEY VERSIONING SYSTEM 

async function generateNewKey() {
    return crypto.randomBytes(32).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function isValidKey(key) {
    return /^[A-Za-z0-9_-]{43}$/.test(key); // 32 bytes Base64 URL-safe
}

async function loadAllKeys() {
    try {
        const data = await fs.readFile(KEYS_FILE, 'utf8');
        return JSON.parse(data);
    } catch {
        return { keys: {}, currentKeyId: null };
    }
}

async function saveAllKeys(keysData) {
    await fs.writeFile(KEYS_FILE, JSON.stringify(keysData, null, 2));
}

async function ensureCurrentKey() {
    const keysData = await loadAllKeys();
    
    if (!keysData.currentKeyId || !keysData.keys[keysData.currentKeyId]) {
        const newKey = await generateNewKey();
        const newKeyId = 'key_' + Date.now();
        keysData.keys[newKeyId] = newKey;
        keysData.currentKeyId = newKeyId;
        await saveAllKeys(keysData);
        console.log('Created new key with ID:', newKeyId);
    }
    
    return keysData;
}

async function getCurrentKey() {
    const keysData = await loadAllKeys();
    const keyId = keysData.currentKeyId;
    if (!keyId || !keysData.keys[keyId]) {
        throw new Error('No current key available');
    }
    return { keyId, key: keysData.keys[keyId] };
}

async function getKeyById(keyId) {
    const keysData = await loadAllKeys();
    const key = keysData.keys[keyId];
    if (!key) {
        throw new Error(`Key not found: ${keyId}`);
    }
    return key;
}

//PASSWORD ENCRYPTION/DECRYPTION
async function encryptPasswordData(service, username, password, url) {
    const { keyId, key } = await getCurrentKey();

    const secret = new fernet.Secret(key);
    const token = new fernet.Token({
        secret: secret
    });

    const encrypted = token.encode(JSON.stringify({
        service,
        username,
        password,
        url
    }));

    console.log('Encrypted password for service:', service, 'with keyId:', keyId);

    return {
        encrypted,
        keyId,
        service,
        username,
        password,
        url
    };
}
async function decryptPasswordData(entry) {
    const { encrypted, keyId, service } = entry;

    try {
        const key = await getKeyById(keyId);

        const secret = new fernet.Secret(key);
        const token = new fernet.Token({
            secret: secret,
            token: encrypted
        });

        const decrypted = token.decode();

        return JSON.parse(decrypted);

    } catch (err) {
        console.error(
            'Error decrypting password for service:',
            service,
            'with keyId:',
            keyId,
            err.message
        );
        throw err;
    }
}

async function addPassword(service, username, password, url) {
    console.log('addPassword called for service:', service);
    const encryptedEntry = await encryptPasswordData(service, username, password, url);
    let passwords = [];
    try {
        const fileData = await fs.readFile(PASSWORD_FILE, 'utf8');
        passwords = JSON.parse(fileData);
    } catch {
        passwords = [];
    }
    passwords.push(encryptedEntry);
    console.log('Storing passwords array with', passwords.length, 'items');
    await fs.writeFile(PASSWORD_FILE, JSON.stringify(passwords, null, 2));
}

async function rotateKeysSafely() {
    console.log("Starting safe key rotation...");

    //Load current key
    const keysData = await loadAllKeys();
    const currentKeyId = keysData.currentKeyId;
    const currentKey = keysData.keys[currentKeyId];

    if (!currentKey) {
        throw new Error("No valid key found");
    }

    // Load passwords
    let encryptedEntries = [];
    try {
        const data = await fs.readFile(PASSWORD_FILE, 'utf8');
        if (!data.trim()) {
            console.log("No passwords found, skipping rotation.");
            return;
        }
        encryptedEntries = JSON.parse(data);
    } catch {
        console.log("No password file, skipping rotation.");
        return;
    }

    // STRICT DECRYPT
    const decryptedEntries = [];

    for (const entry of encryptedEntries) {
        try {
            const secret = new fernet.Secret(currentKey);
            const token = new fernet.Token({
                secret,
                token: entry.encrypted
            });

            const decrypted = JSON.parse(token.decode());
            decryptedEntries.push(decrypted);

        } catch (err) {
            console.error("Cannot decrypt entry:", entry.service);

            //HARD FAIL
            throw new Error("Key mismatch or corrupted data. Rotation aborted.");
        }
    }

    console.log("All entries decrypted successfully");

    //GENERATE NEW KEY
    const newKey = await generateNewKey();
    const newKeyId = "key_" + Date.now();

    //RE-ENCRYPT
    const reEncryptedEntries = [];

    for (const entry of decryptedEntries) {
        const secret = new fernet.Secret(newKey);
        const token = new fernet.Token({ secret });

        const encrypted = token.encode(JSON.stringify(entry));

        reEncryptedEntries.push({
            service: entry.service,
            encrypted,
            keyId: newKeyId
        });
    }

    //WRITE TEMP
    const tmpFile = PASSWORD_FILE + ".tmp";
    await fs.writeFile(tmpFile, JSON.stringify(reEncryptedEntries, null, 2));

    //ATOMIC SWAP
    await fs.rename(tmpFile, PASSWORD_FILE);

    //REPLACE KEY
    const newKeysData = {
        keys: {
            [newKeyId]: newKey
        },
        currentKeyId: newKeyId
    };

    await saveAllKeys(newKeysData);

    console.log("Rotation complete. Old key destroyed.");
}

let mainWindow;
let lockWindow;


app.whenReady().then(async () => {
    await ensureFileExists(KEYS_FILE);
    await ensureFileExists(PASSWORD_FILE);
    await ensureCurrentKey();
    

    const mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            preload: path.join(__dirname, 'src/preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });

    mainWindow.loadFile(path.join(__dirname, 'src', 'lock.html'));
});

ipcMain.on('add-password', (event, data) => {
    console.log('IPC: add-password event received', data);
    const { service, username, password, url } = data;
addPassword(service, username, password, url)
        .then(() => {
            console.log('Password added successfully, sending passwords-updated');
            event.reply('passwords-updated');
        })
        .catch(err => console.error('Error adding password:', err));
});

ipcMain.on("unlock-success", async () => {
    // Close lock window
    if (lockWindow) {
        lockWindow.close();
        lockWindow = null;
    }

    // Create main app window ONLY after unlock
    mainWindow = new BrowserWindow({
        width: 900,
        height: 500,
        webPreferences: {
            preload: path.join(__dirname, 'src/preload.js'),
            contextIsolation: true
        }
    });

    mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

    // Safe to rotate keys
    try {
        await rotateKeysSafely();
    } catch (err) {
        console.error("Rotation failed:", err.message);
    }
});

// Update the get-passwords handler
ipcMain.handle('get-passwords', async () => {
    try {
        let data;
        try {
            data = await fs.readFile(PASSWORD_FILE, 'utf8');
        } catch {
            return []; // File doesn't exist yet, return empty array
        }
        if (!data || !data.trim()) {
            return []; // File is empty
        }
        const encryptedEntries = JSON.parse(data);
        const passwords = [];
        for (const entry of encryptedEntries) {
            try {
                const decrypted = await decryptPasswordData(entry);
                passwords.push({
                    service: decrypted.service,
                    username: decrypted.username,
                    password: decrypted.password,
                    url: decrypted.url
                });
            } catch (entryErr) {
                console.error('Error decoding entry:', entryErr.message, 'Entry:', entry);
            }
        }
        return passwords;
    } catch (err) {
        console.error('Error loading passwords:', err);
        return [];
    }
});

ipcMain.handle("export-passwords", async () => {
    try {
        const data = await fs.readFile(PASSWORD_FILE, "utf8");
        const encryptedEntries = JSON.parse(data || "[]");

        const result = [];

        for (const entry of encryptedEntries) {
            const decrypted = await decryptPasswordData(entry);
            result.push(decrypted);
        }

        return result;

    } catch {
        return [];
    }
});

ipcMain.handle("import-passwords", async (event, data) => {
    const newEntries = [];

    for (const entry of data) {
        const encrypted = await encryptPasswordData(
            entry.service,
            entry.password
        );
        newEntries.push(encrypted);
    }

    await fs.writeFile(PASSWORD_FILE, JSON.stringify(newEntries, null, 2));
});




// PIN CREATION

const PIN_FILE = path.join(__dirname, 'pin.json');
function hashPin(pin) {
    return crypto.createHash('sha256').update(pin).digest('hex');
}

async function setPin(pin) {
    const hashed = hashPin(pin);
    await fs.writeFile(PIN_FILE, JSON.stringify({ pin: hashed }));
}

async function verifyPin(pin) {
    try {
        const data = JSON.parse(await fs.readFile(PIN_FILE, 'utf8'));
        return data.pin === hashPin(pin);
    } catch {
        return false;
    }
}

ipcMain.handle("has-pin", async () => {
    try {
        await fs.access(PIN_FILE);
        return true;
    } catch {
        return false;
    }
});
ipcMain.handle("set-pin", async (event, pin) => {
    if (pin.length < 4) {
       return alert("PIN must be at least 4 digits");
    } else {
        const hashed = hashPin(pin);
        await fs.writeFile(PIN_FILE, JSON.stringify({ pin: hashed }));
    }
});

ipcMain.handle("verify-pin", async (event, pin) => {
    return await verifyPin(pin);
});


app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});