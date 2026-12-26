/**
 * BOFF-23756: Bitbucket pull requests carry their source branch, and the
 * list can be filtered by it.
 */
import { afterEach, describe, expect, mock, test } from "bun:test";

import { BitbucketProvider } from "../src/provider.js";

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

const stubHost = {
  storage: {
    get: async () => null,
    set: async () => {},
    delete: async () => true,
  },
} as never;

const bbPr = (id: number, state: string, branch: string) => ({
  id,
  title: `PR ${id}`,
  state,
  created_on: "2026-12-20T00:00:00Z",
  updated_on: "2026-12-21T00:00:00Z",
  closed_on: state === "OPEN" ? undefined : "2026-12-21T00:00:00Z",
  links: { html: { href: `https://bitbucket.org/w/r/pull-requests/${id}` } },
  source: { branch: { name: branch }, commit: { hash: `sha${id}` } },
  destination: { branch: { name: "main" } },
});

function serve(values: unknown[], urls: string[]) {
  globalThis.fetch = mock(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    urls.push(url);
    const payload = url.endsWith("/user") ? { username: "u" } : { values };
    return new Response(JSON.stringify(payload), {
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("Bitbucket pull request head branch", () => {
  test("maps source/destination branch, commit and closed time", async () => {
    serve([bbPr(1, "MERGED", "lane/x"), bbPr(2, "OPEN", "y")], []);
    const p = new BitbucketProvider(stubHost);
    await p.saveCredentials({ kind: "pat", token: "u:abc" });
    const [merged, open] = await p.listPullRequests("w/r", { state: "all" });
    expect(merged?.state).toBe("merged");
    expect(merged?.headBranch).toBe("lane/x");
    expect(merged?.headSha).toBe("sha1");
    expect(merged?.baseBranch).toBe("main");
    expect(merged?.closedAt).toBe("2026-12-21T00:00:00Z");
    expect(open?.closedAt).toBeUndefined();
  });

  test("sends one state parameter per state and a branch query", async () => {
    const urls: string[] = [];
    serve([bbPr(1, "MERGED", "lane/x"), bbPr(2, "OPEN", "other")], urls);
    const p = new BitbucketProvider(stubHost);
    await p.saveCredentials({ kind: "pat", token: "u:abc" });
    const list = await p.listPullRequests("w/r", {
      state: "all",
      headBranch: "lane/x",
    });
    expect(list.map((x) => x.id)).toEqual(["1"]);
    const listUrl = new URL(
      urls.find((u) => u.includes("/pullrequests?")) ?? "",
    );
    expect(listUrl.searchParams.getAll("state")).toEqual([
      "OPEN",
      "MERGED",
      "DECLINED",
      "SUPERSEDED",
    ]);
    expect(listUrl.searchParams.get("q")).toBe('source.branch.name="lane/x"');
  });
});
