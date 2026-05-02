const { contextBridge, ipcRenderer } = require('electron');
// Expose IPCRenderer for communication between main and renderer processes
contextBridge.exposeInMainWorld('ipc', {
    send: (channel, data) => ipcRenderer.send(channel, data),
    on: (channel, func) => {
        const subscription = (_, ...args) => func(...args);
        ipcRenderer.on(channel, subscription);
        return () => ipcRenderer.removeListener(channel, subscription);
    },
    invoke: (channel, data) => ipcRenderer.invoke(channel, data)
});

// Expose necessary Node.js APIs to the renderer
contextBridge.exposeInMainWorld('main', {
    exists: (filePath) => fs.existsSync(filePath),
    readFileSync: (filePath) => fs.readFileSync(filePath, 'utf8'),
    writeFileSync: (filePath, data) => fs.writeFileSync(filePath, data)
});