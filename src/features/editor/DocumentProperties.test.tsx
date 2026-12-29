import { fireEvent, render, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { DocumentProperties } from "./DocumentProperties";

it("keeps raw properties out of the document and returns focus after dismissal", () => {
  const metadata = "title: <a>属性</a>";
  const { container } = render(<DocumentProperties metadata={metadata} zh />);
  expect(screen.queryByText(metadata)).toBeNull();
  const button = screen.getByRole("button", { name: "文档属性" });
  button.focus();
  fireEvent.click(button);
  expect(screen.getByText(metadata)).toBeVisible();
  expect(container.querySelector("a,details")).toBeNull();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(button).toHaveFocus();
});
