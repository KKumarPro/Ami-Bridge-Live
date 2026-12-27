"use strict";

const dns = require("dns").promises;
const { isDisposableEmailDomain } = require("disposable-email-domains-js");
const { fail } = require("../utils/fields");
const logger = require("../utils/logger");

/**
 * Is this an address that can receive mail and belongs to somebody? It must be well formed, not
 * from a temporary mail service, and its domain must accept mail. Whether the mailbox itself
 * exists is proven by the code we send there. The list of temporary services grows with the
 * monthly package updates.
 */
const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;

// Typing mistakes of the big services. Some of these domains exist and collect stray mail.
const MEANT = {
  "gmail.com": /^(gmial|gmai|gmal|gmil|gamil|gnail|gmali|gmaill|gmaul|gmsil|gimail|gemail|ggmail|gmeil)\.com$|^gmail\.(con|cmo|co|cm|om|comm|vom|in|co\.in)$/,
  "yahoo.com": /^(yaho|yhoo|yahooo|yaoo|yahho|uahoo)\.com$|^yahoo\.(con|cmo|cm|om|comm|vom)$/,
  "hotmail.com": /^(hotmial|hotmal|hotmai|hotmil|hotamil|hitmail|homail)\.com$|^hotmail\.(con|cmo|cm|om|comm|vom)$/,
  "outlook.com": /^(outlok|outloo|outllok|outlock|oulook|otlook)\.com$|^outlook\.(con|cmo|cm|om|comm|vom)$/,
};

const TEMPORARY = "Temporary email addresses are not accepted. Use your own email.";

const DNS_MS = 4000;
const KEEP_MS = 60 * 60_000;
const answers = new Map(); // domain -> { reason, until }

/** Why a domain can't be used, or null. Undecided when DNS itself has a problem. */
const lookUp = async (domain) => {
  let timer;
  try {
    const servers = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), DNS_MS); }),
    ]);
    // An empty name or "." is how a domain says that it takes no mail (RFC 7505)
    const hosts = servers.map((s) => s.exchange.toLowerCase().replace(/\.$/, "")).filter(Boolean);
    if (!hosts.length) return "none";
    // Temporary services use many domains, but the same few mail servers
    const isTemporary = (host) => host.split(".").slice(0, -1).some((_, i, parts) => isDisposableEmailDomain([...parts.slice(i), host.split(".").at(-1)].join(".")));
    return hosts.some(isTemporary) ? "temporary" : null;
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") return "none";
    // Not the visitor's fault. The code sent by mail still has to arrive.
    logger.warn("[Email] Domain could not be checked:", err.code || err.message);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

const domainProblem = async (domain) => {
  const known = answers.get(domain);
  if (known && known.until > Date.now()) return known.reason;
  const reason = await lookUp(domain);
  if (answers.size > 5000) answers.clear();
  if (reason !== undefined) answers.set(domain, { reason, until: Date.now() + KEEP_MS });
  return reason;
};

/** What is wrong with a (lower case) email address, in words for the user, or null. */
const emailProblem = async (email) => {
  const at = typeof email === "string" ? email.lastIndexOf("@") : -1;
  const local = at > 0 ? email.slice(0, at) : "";
  const domain = at > 0 ? email.slice(at + 1) : "";
  if (email?.length > 254 || local.length > 64 || !LOCAL.test(local) || !DOMAIN.test(domain)) {
    return "Enter a full email address, like name@gmail.com.";
  }
  const meant = Object.keys(MEANT).find((name) => MEANT[name].test(domain));
  if (meant) return `Did you mean ${local}@${meant}?`;
  if (isDisposableEmailDomain(domain)) return TEMPORARY;
  if (domain === "gmail.com" && !/^[a-z0-9.]{6,}$/.test(local.split("+")[0])) {
    return "This is not a Gmail address: those have at least 6 letters, numbers or dots before the @.";
  }
  const reason = await domainProblem(domain);
  if (reason === "temporary") return TEMPORARY;
  if (reason === "none") return `${domain} does not receive email. Check the address, or use another one.`;
  return null;
};

const checkEmail = async (email) => {
  const problem = await emailProblem(email);
  if (problem) fail("email", problem);
};

module.exports = { emailProblem, checkEmail };
