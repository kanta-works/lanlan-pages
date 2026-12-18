import { setText, t } from "../../shared/i18n.js";
import { formatPriceRange } from "./pricing.js";
import { estimateLabel } from "./review.js";
import { populateList, populateDescription } from "../../shared/dom.js";

export function renderEstimate(config, service, selection, estimate) {
  const label = estimateLabel(estimate);
  setText(document.querySelector("#commission-price"), label);
  setText(document.querySelector("#mobile-estimate-price"), label);
  setText(document.querySelector("#estimate-announcement"), () =>
    t("預估金額：{price}", { price: t(label) }),
  );
  populateDescription(
    "#estimate-breakdown",
    estimate.items.map((item) => [
      item.label,
      formatPriceRange(item.min, item.max, estimate.currency),
    ]),
  );
  populateList("#estimate-notes", estimate.notes);
  const complexity = config.services[service].pricing.complexityPerCharacter;
  const complexityPercent = config.services[service].pricing.complexityPercent;
  const characterCount = Number(selection.characterCount) === 2 ? 2 : 1;
  populateList(
    "#complexity-fees",
    complexity
      ? Array.from(
          { length: characterCount },
          (_, index) => () =>
            t("角色 {number}：+{price}", {
              number: index + 1,
              price: formatPriceRange(complexity.min, complexity.max, estimate.currency),
            }),
        )
      : complexityPercent
        ? [() => t("角色複雜費：+{min}% ~ {max}%（折扣與商用加價後小計）", complexityPercent)]
        : [],
  );
}
