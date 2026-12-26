/// <reference types="chrome" />
// The extension's worker: the toolbar button opens the reader's page.
chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("reader.html") });
});
