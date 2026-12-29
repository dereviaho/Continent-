import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), from: vi.fn(), getUser: vi.fn(), changePassword: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getSession: mocks.session }));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({
  from: mocks.from, auth: { admin: { getUserById: mocks.getUser, updateUserById: mocks.changePassword } },
}) }));
import { POST } from "@/app/api/employees/collection/[id]/route";

const id = "b10258b4-98f3-4745-a296-eccb22c174de";
const owner = { id: "owner-account", organizationId: "owner-org", role: "owner", isDemoOrg: false };
function query(value: unknown) {
  const q = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({data:value,error:null}), update: vi.fn(), delete: vi.fn() };
  for (const fn of [q.select,q.eq,q.update,q.delete]) fn.mockReturnValue(q);
  return q;
}
const scope = { app_metadata: { cc_scope: "collection_only" }, email_confirmed_at: "2026-12-17T10:06:00Z" };
function invoke(action: string, confirmed = true) {
  return POST(new NextRequest("https://example.invalid/api/employees/collection/id", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({action,confirmed}),
  }), { params: Promise.resolve({id}) });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue(owner);
  mocks.getUser.mockResolvedValue({data:{user:scope},error:null});
  mocks.changePassword.mockResolvedValue({data:{user:scope},error:null});
});
describe("owner-only collection access controls", () => {
  it("rejects ordinary accountants, HR delegates and unconfirmed actions before accessing grants", async () => {
    for (const role of ["accountant","hr_editor","restaurant_admin","collection_editor"]) {
      mocks.session.mockResolvedValueOnce({...owner,role});
      expect((await invoke("disable")).status).toBe(403);
    }
    expect((await invoke("reset",false)).status).toBe(422);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("filters grants by organization and exact identity and won't touch unrelated accounts", async () => {
    const missing = query(null); mocks.from.mockReturnValue(missing);
    expect((await invoke("reset")).status).toBe(404);
    expect(missing.eq.mock.calls).toEqual([["organization_id","owner-org"],["grantee_id",id]]);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
  it("generates a private uncached replacement password without touching roles or membership", async () => {
    const grant = query({grantee_id:id,enabled:true}); mocks.from.mockReturnValueOnce(grant).mockReturnValueOnce(query(null));
    const res = await invoke("reset");
    const result=await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(result.password).toMatch(/^A7![A-Za-z0-9_-]{32}$/);
    expect(mocks.changePassword).toHaveBeenCalledWith(id,{password:result.password,email_confirm:true});
    expect(grant.update).not.toHaveBeenCalled();
    expect(mocks.from).toHaveBeenCalledWith("collection_activation_tokens");
  });
  it("rejects HR identities and normal accounts even with a grant", async () => {
    mocks.from.mockReturnValue(query({grantee_id:id,enabled:true}));
    mocks.getUser.mockResolvedValueOnce({data:{user:{app_metadata:{cc_scope:"hr_only"}}},error:null});
    expect((await invoke("reset")).status).toBe(409);
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
  it("supports first password reset for unactivated users", async () => {
    mocks.getUser.mockResolvedValueOnce({data:{user:{app_metadata:{cc_scope:"collection_only"}}},error:null});
    mocks.from.mockReturnValueOnce(query({grantee_id:id,enabled:true})).mockReturnValueOnce(query(null));
    expect((await invoke("reset")).status).toBe(200);
  });
  it("changes only the enabled flag on the scoped membership, not the password or reports", async () => {
    const grant=query({grantee_id:id,enabled:true}), changed=query({enabled:false});
    mocks.from.mockReturnValueOnce(grant).mockReturnValueOnce(changed);
    const res=await invoke("disable");
    expect(await res.json()).toEqual({enabled:false});
    expect(changed.update).toHaveBeenCalledWith({enabled:false});
    expect(changed.eq.mock.calls).toEqual([["organization_id","owner-org"],["grantee_id",id],["enabled",true]]);
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
});
