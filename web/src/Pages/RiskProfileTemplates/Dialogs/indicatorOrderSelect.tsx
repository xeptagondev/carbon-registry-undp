import { useMemo } from "react";
import { Button, Select, Space, Tag, Tooltip } from "antd";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";

import { RiskProfileOption } from "../Interfaces/riskProfileTemplate.interface";

interface IndicatorOrderSelectProps {
  value?: string[];
  onChange?: (value: string[]) => void;
  options: RiskProfileOption[];
  placeholder?: string;
  reorderHint?: string;
}

// A multi-select whose ORDER is meaningful: the array position is written to the link
// table's sortOrder and is the order developers see.
//
// Reordering is done with explicit left/right buttons on each tag rather than drag and
// drop. No drag-and-drop library is installed and the project is on antd 4.24, so the
// alternatives were adding a dependency or hand-rolling HTML5 draggable inside
// `tagRender`. The data model is identical either way - sortOrder on the link table - so
// this control can be upgraded to dragging later without a migration or an API change.
const IndicatorOrderSelect = ({
  value,
  onChange,
  options,
  placeholder,
  reorderHint,
}: IndicatorOrderSelectProps) => {
  const selected = value ?? [];

  const describe = useMemo(() => {
    const map = new Map(options.map((o) => [o.code, o.description]));
    return (code: string) => map.get(code) ?? code;
  }, [options]);

  const move = (index: number, delta: number) => {
    const next = [...selected];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange?.(next);
  };

  return (
    <div className="indicator-order-select">
      <Select
        mode="multiple"
        style={{ width: "100%" }}
        placeholder={placeholder}
        value={selected}
        onChange={(next: string[]) => onChange?.(next)}
        optionFilterProp="label"
        // The tags antd renders are not reorderable, so the chosen set is shown as an
        // ordered list below instead of relying on the control's own tags.
        options={options.map((o) => ({
          value: o.code,
          label: `${o.code} · ${o.description}`,
        }))}
      />
      {selected.length > 1 && (
        <div className="ordered-tags">
          {reorderHint && <div className="muted">{reorderHint}</div>}
          <Space size={4} wrap>
            {selected.map((code, index) => (
              <Tag key={code} className="ordered-tag">
                <Space size={2}>
                  <span className="order-index">{index + 1}</span>
                  <Tooltip title={describe(code)}>
                    <span>{code}</span>
                  </Tooltip>
                  <Button
                    type="text"
                    size="small"
                    icon={<LeftOutlined />}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  />
                  <Button
                    type="text"
                    size="small"
                    icon={<RightOutlined />}
                    disabled={index === selected.length - 1}
                    onClick={() => move(index, 1)}
                  />
                </Space>
              </Tag>
            ))}
          </Space>
        </div>
      )}
    </div>
  );
};

export default IndicatorOrderSelect;
