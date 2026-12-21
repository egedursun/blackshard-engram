import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { Avatar, photoSrc } from "./avatar";

describe("one avatar for people, profiles and peers", () => {
  test("a photo wins, then the locale-aware initial on the seed's colours, then a neutral glyph", () => {
    setDeviceLanguage("tr");
    const photo = render(<Avatar seed="a" name="ılgın" src={photoSrc("QUJD")} />);
    expect(photo.container.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,QUJD");
    const first = render(<Avatar seed="same" name="ılgın" />);
    const again = render(<Avatar seed="same" name="İpek" />);
    expect(first.container.textContent).toBe("I");
    expect(again.container.textContent).toBe("İ");
    expect((first.container.firstElementChild as HTMLElement).style.backgroundImage).toBe((again.container.firstElementChild as HTMLElement).style.backgroundImage);
    const none = render(<Avatar seed="x" name="  " />);
    expect(none.container.querySelector("svg")).not.toBeNull();
    expect(none.container.textContent).toBe("");
    expect(photoSrc(null)).toBeNull();
  });
});
