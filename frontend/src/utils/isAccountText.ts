
export function isAccountText(value: unknown): value is string {
    return typeof value === "string" && value.trim() !== "" && value !== "." && value !== ".." &&
        !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(value);
}
