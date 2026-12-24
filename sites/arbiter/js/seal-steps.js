// The seal tool's steps (seal.html): when a step opens (2 after "Read my offer", 3 after
// "Seal"), take the visitor to it. Its heading gets the keyboard's focus and the page scrolls it
// into view, at once when reduced motion is asked for. Display only: it reads nothing typed and
// imports nothing. A file of this site, not a script inside the page, so that a content security
// policy can refuse every inline script.

/**
 * The steps that open one after the other.
 */
export class SealSteps {
  /**
   * The panels that start closed.
   */
  static IDS = ["terms", "sealed"];

  /**
   * Watch each closed step for the moment it opens.
   */
  static start() {
    for (const id of SealSteps.IDS) {
      const panel = document.getElementById(id);
      new MutationObserver(() => SealSteps.opened(panel)).observe(panel, {attributes: true, attributeFilter: ["hidden"]});
    }
  }

  /**
   * Take the visitor to a step that opened; one that closed is left alone.
   *
   * :param panel: The step's section.
   */
  static opened(panel) {
    if (panel.hidden) {
      return;
    }
    const heading = panel.querySelector("h2");
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollIntoView({block: "start", behavior: reduce ? "auto" : "smooth"});
  }
}

// Start only on the seal tool's page, not when a test imports this module.
if (typeof window !== "undefined" && document.querySelector("#sealed-heading")) {
  SealSteps.start();
}
