/** Settings remembered on the device. */
// Private browsing can refuse storage; settings then last for that visit only.
export function readSetting(key) {
    try {
        return localStorage.getItem(key);
    }
    catch {
        return null;
    }
}
export function saveSetting(key, value) {
    try {
        localStorage.setItem(key, value);
    }
    catch {
        // nothing to do
    }
}
