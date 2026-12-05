"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeSegment = sanitizeSegment;
exports.planInstall = planInstall;
exports.discoveryRoots = discoveryRoots;
exports.isPathInside = isPathInside;
const path = __importStar(require("path"));
/**
 * Lowercases and replaces anything outside [a-z0-9._-] so the id is safe as one folder name.
 */
function sanitizeSegment(value) {
    const cleaned = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^[-.]+|-+$/g, '');
    return cleaned || 'skill';
}
/**
 * Global installs download into the shared root (~/.agents/skills). Universal agents read that root
 * directly; other agents (Claude Code, Windsurf) get a link from their own folder.
 * Workspace installs download straight into the agent's project skills folder: no links inside a repo.
 */
function planInstall(tool, skillId, target) {
    const id = sanitizeSegment(skillId);
    if (target.kind === 'workspace') {
        const installPath = path.join(path.resolve(target.skillsDir), id);
        return { canonicalPath: installPath, installPath, needsLink: false };
    }
    const canonicalPath = path.join(path.resolve(target.canonicalRoot), id);
    if (tool.isUniversal) {
        return { canonicalPath, installPath: canonicalPath, needsLink: false };
    }
    const installPath = path.join(path.resolve(tool.globalDir), id);
    return { canonicalPath, installPath, needsLink: installPath !== canonicalPath };
}
/**
 * Global folders an agent actually reads, so discovery lists only skills that agent can see.
 */
function discoveryRoots(tool, canonicalRoot) {
    const roots = [path.resolve(tool.globalDir)];
    if (tool.isUniversal) {
        roots.push(path.resolve(canonicalRoot));
    }
    return Array.from(new Set(roots));
}
/**
 * True when candidate is root itself or inside it.
 */
function isPathInside(root, candidate) {
    const relative = path.relative(path.resolve(root), path.resolve(candidate));
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
//# sourceMappingURL=SkillInstallPaths.js.map