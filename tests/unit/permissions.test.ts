import { describe, expect, it } from "vitest";
import { can, navForRole } from "@/lib/permissions";

describe("ролі та права", () => {
  it("керівник має повний доступ", () => {
    for (const c of ["manageEmployees", "viewAudit", "manageRestaurants", "managePayments", "exportData", "editConfirmedInvoices"] as const) {
      expect(can("owner", c)).toBe(true);
    }
    expect(navForRole("owner")).toHaveLength(13);
  });
  it("бухгалтер: фінанси й довідники, але не співробітники та журнал", () => {
    expect(can("accountant", "managePayments")).toBe(true);
    expect(can("accountant", "manageSuppliers")).toBe(true);
    expect(can("accountant", "exportData")).toBe(true);
    expect(can("accountant", "manageEmployees")).toBe(false);
    expect(can("accountant", "viewAudit")).toBe(false);
  });
  it("адміністратор ресторану: накладні та обмежена документація", () => {
    expect(can("restaurant_admin", "uploadInvoices")).toBe(true);
    expect(can("restaurant_admin", "confirmInvoices")).toBe(true);
    expect(can("restaurant_admin", "viewFinance")).toBe(false);
    expect(can("restaurant_admin", "manageCollection")).toBe(true);
    expect(can("hr_editor", "manageCollection")).toBe(true);
    expect(can("restaurant_admin", "managePayments")).toBe(false);
    expect(can("restaurant_admin", "viewAllRestaurants")).toBe(false);
    expect(can("restaurant_admin", "editConfirmedInvoices")).toBe(false);
    expect(navForRole("restaurant_admin").map((n) => n.key)).toEqual(["dashboard", "invoices", "procurement", "collection", "notifications", "documentation", "settings"]);
  });
  it("HR export is limited to collection, existing grant is checked by the route",()=>{
    expect(can("hr_editor","exportCollection")).toBe(true);
    expect(can("hr_editor","exportData")).toBe(false);
    expect(can("hr_editor","manageProcurement")).toBe(false);
    expect(can("restaurant_admin","exportCollection")).toBe(false);
    expect(can("owner","exportCollection")).toBe(true);
    expect(can("accountant","exportCollection")).toBe(true);
  });
  it("без ролі — без прав", () => {
    expect(can(null, "uploadInvoices")).toBe(false);
  });
});
