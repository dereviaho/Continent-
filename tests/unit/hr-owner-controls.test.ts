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
import { POST } from "@/app/api/employees/documentation/[id]/route";

const id = "b10258b4-98f3-4745-a296-eccb22c174de";
const owner = { id: "owner-account", organizationId: "owner-org", role: "owner", isDemoOrg: false };
function query(value: unknown) {
  const q = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({data:value,error:null}), update: vi.fn() };
  for (const fn of [q.select,q.eq,q.update]) fn.mockReturnValue(q);
  return q;
}
const scope = { app_metadata: { cc_scope: "hr_only" }, email_confirmed_at: "2026-12-17T10:06:00Z" };
function invoke(action: string, confirmed = true) {
  return POST(new NextRequest("https://example.invalid/api/employees/documentation/id", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({action,confirmed}),
  }), { params: Promise.resolve({id}) });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue(owner);
  mocks.getUser.mockResolvedValue({data:{user:scope},error:null});
  mocks.changePassword.mockResolvedValue({data:{user:scope},error:null});
});
describe("owner-only HR access controls", () => {
  it("rejects ordinary accountants, HR delegates and unconfirmed actions before accessing grants", async () => {
    for (const role of ["accountant","hr_editor","restaurant_admin"]) {
      mocks.session.mockResolvedValueOnce({...owner,role});
      expect((await invoke("disable")).status).toBe(403);
    }
    expect((await invoke("reset",false)).status).toBe(422);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("filters grants by both owner and organization and won't touch unrelated accounts", async () => {
    const missing = query(null); mocks.from.mockReturnValue(missing);
    expect((await invoke("reset")).status).toBe(404);
    expect(missing.eq.mock.calls).toEqual([["organization_id","owner-org"],["owner_id","owner-account"],["grantee_id",id]]);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
  it("generates a private uncached replacement password without touching roles or membership", async () => {
    const grant = query({grantee_id:id,enabled:true}); mocks.from.mockReturnValue(grant);
    const res = await invoke("reset");
    const result=await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(result.password).toMatch(/^A7![A-Za-z0-9_-]{32}$/);
    expect(mocks.changePassword).toHaveBeenCalledWith(id,{password:result.password});
    expect(grant.update).not.toHaveBeenCalled();
  });
  it("changes only the enabled flag on the scoped membership, not the password or documents", async () => {
    const grant=query({grantee_id:id,enabled:true}), changed=query({enabled:false});
    mocks.from.mockReturnValueOnce(grant).mockReturnValueOnce(changed);
    const res=await invoke("disable");
    expect(await res.json()).toEqual({enabled:false});
    expect(changed.update).toHaveBeenCalledWith({enabled:false});
    expect(changed.eq.mock.calls).toEqual([["organization_id","owner-org"],["owner_id","owner-account"],["grantee_id",id],["enabled",true]]);
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
});
