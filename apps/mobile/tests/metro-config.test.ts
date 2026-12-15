import config from "../metro.config";

type Resolution = { type: string; filePath?: string };
type Context = { resolveRequest: jest.Mock };

const resolveRequest = config.resolver.resolveRequest as unknown as (
  context: Context,
  moduleName: string,
  platform: string | null,
) => Resolution;

describe("metro.config.js", () => {
  it("résout three vers sa version ES et non vers la passerelle three.cjs (#140)", () => {
    const context: Context = { resolveRequest: jest.fn() };
    const resolution = resolveRequest(context, "three", "android");

    expect(resolution.type).toBe("sourceFile");
    expect(resolution.filePath).toMatch(/three[\\/]build[\\/]three\.module\.js$/);
    expect(context.resolveRequest).not.toHaveBeenCalled();
  });

  it("délègue les autres modules à la résolution par défaut", () => {
    const resolved = { type: "sourceFile", filePath: "/react/index.js" };
    const context: Context = { resolveRequest: jest.fn().mockReturnValue(resolved) };

    expect(resolveRequest(context, "react", "android")).toBe(resolved);
    expect(context.resolveRequest).toHaveBeenCalledWith(context, "react", "android");
  });
});
