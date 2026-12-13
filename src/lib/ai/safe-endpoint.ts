import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { Agent } from "undici";
import ipaddr from "ipaddr.js";

export function isPublicAddress(address:string) {
  if (!ipaddr.isValid(address)) return false;
  let parsed = ipaddr.parse(address);
  if (parsed instanceof ipaddr.IPv6 && parsed.isIPv4MappedAddress()) {
    parsed = parsed.toIPv4Address();
  }
  return parsed.range() === "unicast";
}

export async function ensurePublicDns(
  hostname:string,
  resolver: (host:string) => Promise<{address:string;family:number}[]> =
    host => dnsLookup(host,{all:true,order:"verbatim"})
) {
  const records = await resolver(hostname);
  if (!records.length || records.some(({address}) => !isPublicAddress(address))) {
    throw new Error("Endpoint must resolve only to public IP addresses");
  }
  return records;
}

function isPublicHttpsEndpoint(value:string, allowQuery = false) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.replace(/^\[|\]$/g,"").toLowerCase().replace(/\.$/,"");
    return url.protocol === "https:" && !url.username && !url.password &&
      (allowQuery || !url.search) && !url.hash && hostname.includes(".") &&
      !["localhost","local","internal","test","example","invalid"].some(
        suffix => hostname === suffix || hostname.endsWith(`.${suffix}`)
      ) && !ipaddr.isValid(hostname);
  } catch {
    return false;
  }
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  void ensurePublicDns(hostname).then(
    records => {
      if (typeof options === "object" && options.all) {
        callback(null, records);
      } else {
        callback(null, records[0].address, records[0].family);
      }
    },
    () => callback(Object.assign(new Error("Endpoint DNS is not public"), {code:"EACCES"}), "", 0)
  );
};

const dispatcher = new Agent({connect:{lookup:publicLookup}});

export function isSafeOpenAiEndpoint(endpoint:string) {
  return isPublicHttpsEndpoint(endpoint);
}

export function createSafeOpenAiFetch(fetcher:typeof fetch = fetch, allowQuery = false):typeof fetch {
  return (input,init={}) => {
    const rawUrl = input instanceof Request ? input.url : String(input);
    if (!isPublicHttpsEndpoint(rawUrl, allowQuery)) throw new Error("OpenAI-compatible endpoint must be public HTTPS");
    return fetcher(input,{
      ...init,
      cache:"no-store",
      redirect:"error",
      dispatcher,
    } as RequestInit);
  };
}
