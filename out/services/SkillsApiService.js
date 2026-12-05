"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.skillsApiService = exports.SkillsApiService = void 0;
const SkillLookup_1 = require("../common/SkillLookup");
const HttpClient_1 = require("./HttpClient");
const UI_1 = require("../common/UI");
/**
 * SkillsApiService - Handles all communication with skillsmp.com API
 * Includes caching, error handling, and search functionality
 */
class SkillsApiService {
    static API_BASE = 'https://skillsmp.com/api/v1';
    static API_KEY = 'sk_live_skillsmp_xOJ-jdymDoGS9FBzTWVcwk_hdnQ9QGGeMRFstrbYArk';
    static CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
    searchCache = new Map();
    detailCache = new Map();
    /**
     * Search for skills by query string
     * Results are cached for 5 minutes
     */
    async search(query, page = 1, limit = 50) {
        const cacheKey = `${query}:${page}:${limit}`;
        // Check cache first
        if (this.searchCache.has(cacheKey)) {
            const cached = this.searchCache.get(cacheKey);
            if (Date.now() - cached.timestamp < SkillsApiService.CACHE_TTL_MS) {
                (0, UI_1.logToOutput)(`[Cache HIT] search: ${query}`);
                return cached.skills;
            }
        }
        try {
            (0, UI_1.logToOutput)(`[API] Searching skills: ${query}`);
            const response = await this.makeRequest(`/skills/search?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}&sortBy=stars`);
            const parsed = JSON.parse(response);
            const skills = this.extractSkillsFromSearchResponse(parsed);
            this.searchCache.set(cacheKey, {
                skills,
                timestamp: Date.now()
            });
            return skills;
        }
        catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            (0, UI_1.logToOutput)(`[ERROR] Search failed: ${errorMsg}`);
            throw error;
        }
    }
    /**
     * Find one skill in the marketplace.
     *
     * SkillsMP has no "get skill by id" endpoint (GET /skills/{id} returns 404 ENDPOINT_NOT_FOUND), and
     * searching for an id returns nothing. So this searches by the skill's folder name, narrowed to its
     * GitHub owner, and matches the result exactly. Results, including "not found", are cached so a skill
     * costs at most one search of the shared daily allowance. With no name or GitHub URL to search by,
     * it returns null without calling the API.
     */
    async fetchDetail(skillId, hint = {}) {
        const cached = this.detailCache.get(skillId);
        if (cached && Date.now() - cached.timestamp < SkillsApiService.CACHE_TTL_MS) {
            (0, UI_1.logToOutput)(`[Cache HIT] detail: ${skillId}${cached.skill ? '' : ' (not found)'}`);
            return cached.skill;
        }
        const lookup = (0, SkillLookup_1.buildSkillLookupQuery)(hint);
        if (!lookup) {
            (0, UI_1.logToOutput)(`[API] Skipping marketplace lookup for ${skillId}: no name or GitHub URL to search by`);
            return null;
        }
        try {
            const params = new URLSearchParams({ page: '1', limit: '50', sortBy: 'stars' });
            if (lookup.q) {
                params.set('q', lookup.q);
            }
            if (lookup.creator) {
                params.set('creator', lookup.creator);
            }
            (0, UI_1.logToOutput)(`[API] Looking up skill ${skillId} (q="${lookup.q}"${lookup.creator ? `, creator=${lookup.creator}` : ''})`);
            const response = await this.makeRequest(`/skills/search?${params.toString()}`);
            const skills = this.extractSkillsFromSearchResponse(JSON.parse(response));
            const match = skills.find((candidate) => (0, SkillLookup_1.isSameSkill)(candidate, skillId, hint)) || null;
            (0, UI_1.logToOutput)(match
                ? `[API] Found ${skillId} in the marketplace`
                : `[API] ${skillId} not found in ${skills.length} search results`);
            this.detailCache.set(skillId, { skill: match, timestamp: Date.now() });
            return match;
        }
        catch (error) {
            // Not cached: a transient failure (rate limit, network) should not hide the skill for 5 minutes.
            (0, UI_1.logToOutput)(`[ERROR] Skill lookup failed for ${skillId}: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }
    /**
     * Clear all caches
     */
    clearCache() {
        this.searchCache.clear();
        this.detailCache.clear();
        (0, UI_1.logToOutput)('[Cache] Cleared all caches');
    }
    /**
     * Make HTTPS request to API
     */
    async makeRequest(endpoint) {
        const response = await (0, HttpClient_1.httpGet)(`${SkillsApiService.API_BASE}${endpoint}`, {
            headers: {
                'Authorization': `Bearer ${SkillsApiService.API_KEY}`,
                'Content-Type': 'application/json'
            },
            label: 'SkillsMP'
        });
        const data = response.body.toString('utf8');
        if (response.statusCode === 200) {
            return data;
        }
        let endpointMessage = '';
        try {
            const parsed = JSON.parse(data);
            if (parsed.error?.code || parsed.error?.message) {
                endpointMessage = ` (${parsed.error.code || 'UNKNOWN'}: ${parsed.error.message || 'No message'})`;
            }
        }
        catch {
            // Keep default status-only error when body is not JSON.
        }
        throw new Error(`API Error: ${response.statusCode} ${response.statusMessage}${endpointMessage}`);
    }
    /**
     * Normalize search response payloads from API.
     * Supported shapes:
     * 1) { success: true, data: { skills: Skill[] } }
     * 2) { data: Skill[] }
     * 3) Skill[]
     */
    extractSkillsFromSearchResponse(payload) {
        if (Array.isArray(payload)) {
            return payload.map((item) => this.normalizeSkill(item)).filter((s) => s !== null);
        }
        if (this.isRecord(payload)) {
            const apiResponse = payload;
            if (Array.isArray(apiResponse.data)) {
                return apiResponse.data
                    .map((item) => this.normalizeSkill(item))
                    .filter((s) => s !== null);
            }
            if (this.isRecord(apiResponse.data) && Array.isArray(apiResponse.data.skills)) {
                return (apiResponse.data.skills)
                    .map((item) => this.normalizeSkill(item))
                    .filter((s) => s !== null);
            }
        }
        throw new Error('Unexpected search response shape from API');
    }
    /**
     * Normalize raw API object into Skill.
     */
    normalizeSkill(raw) {
        if (!this.isRecord(raw)) {
            return null;
        }
        const id = this.toStringOrEmpty(raw.id);
        const name = this.toStringOrEmpty(raw.name);
        const author = this.toStringOrEmpty(raw.author);
        if (!id || !name || !author) {
            return null;
        }
        return {
            id,
            name,
            author,
            description: this.toStringOrEmpty(raw.description),
            githubUrl: this.toStringOrEmpty(raw.githubUrl ?? raw.github_url),
            skillUrl: this.toStringOrEmpty(raw.skillUrl ?? raw.skill_url),
            stars: this.toNumberOrZero(raw.stars),
            updatedAt: this.toStringOrEmpty(raw.updatedAt ?? raw.updated_at),
            tags: Array.isArray(raw.tags)
                ? raw.tags.map((tag) => this.toStringOrEmpty(tag)).filter((tag) => tag.length > 0)
                : undefined
        };
    }
    isRecord(value) {
        return typeof value === 'object' && value !== null;
    }
    toStringOrEmpty(value) {
        if (typeof value === 'string') {
            return value;
        }
        if (typeof value === 'number' || typeof value === 'boolean') {
            return String(value);
        }
        return '';
    }
    toNumberOrZero(value) {
        if (typeof value === 'number' && Number.isFinite(value)) {
            return value;
        }
        if (typeof value === 'string') {
            const parsed = Number(value);
            if (Number.isFinite(parsed)) {
                return parsed;
            }
        }
        return 0;
    }
}
exports.SkillsApiService = SkillsApiService;
// Export singleton instance
exports.skillsApiService = new SkillsApiService();
//# sourceMappingURL=SkillsApiService.js.map