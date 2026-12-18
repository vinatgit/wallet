// Runs in Wallet's window before its pages load, and gives them a few desktop-only abilities
// (window.walletDesktop). Pages can't reach Node or Electron otherwise.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('walletDesktop', {
  touchId: {
    /** { available, savedEmail }: whether this Mac can use Touch ID, and the saved sign-in's email. */
    status: () => ipcRenderer.invoke('touch-id:status'),
    /** Asks for Touch ID, then returns the saved { email, password }, or null if cancelled. */
    unlock: () => ipcRenderer.invoke('touch-id:unlock'),
    /** Holds a sign-in to save once it has worked (commit) or drop if it didn't (discard). */
    stage: (email, password) => ipcRenderer.invoke('touch-id:stage', String(email), String(password)),
    commit: () => ipcRenderer.invoke('touch-id:commit'),
    discard: () => ipcRenderer.invoke('touch-id:discard'),
    /** Deletes the saved sign-in. */
    forget: () => ipcRenderer.invoke('touch-id:forget'),
  },
})
