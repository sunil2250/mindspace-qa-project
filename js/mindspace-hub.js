/**
 * mindspace-hub.js - Universal client integration hub
 * Aggregates all 6 feature modules onto window.MindspaceHub
 */

import * as Billing from "./billing-module.js?v=2";
import * as Workspace from "./workspace-module.js?v=2";
import * as Teams from "./teams-module.js?v=4";
import * as Auth from "./auth-security-module.js?v=5";
import * as Notes from "./notes-productivity-module.js?v=2";
import * as AI from "./ai-module.js?v=2";

window.MindspaceHub = {
    Billing,
    Workspace,
    Teams,
    Auth,
    Notes,
    AI,
    isReady: true
};

window.dispatchEvent(new CustomEvent("mindspace-hub-ready", { detail: window.MindspaceHub }));
console.log("Mindspace Real AWS Hub Loaded: 6 Enterprise Modules Ready", window.MindspaceHub);
