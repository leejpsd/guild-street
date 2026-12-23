// The rules module the member sites run, and the shared package table it reads.
//
// The arbiter imports the template's copy, members/template/member-rules.js; every member
// site carries the same file (tools/gen-member.mjs copies it). The arbiter never runs code
// from a member's site: it fetches only data (member.json) and applies its own copy of the
// rules to it, so a member who hosts an older page still gets quotes by these rules.
export { MemberRules } from "../../../members/template/member-rules.js";
export { PACKAGE_KINDS } from "../../../members/template/package-kinds.js";
