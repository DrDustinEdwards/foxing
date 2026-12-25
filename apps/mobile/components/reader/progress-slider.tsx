import { useLayoutEffect, useRef, useState } from "react";
import { View, Text, PanResponder, type LayoutChangeEvent } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";

// Drawn here, not the community slider, which would be one more native dependency.
export function ProgressSlider({
  value,
  onSlidingComplete,
}: {
  value: number;
  onSlidingComplete: (fraction: number) => void;
}) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState(value);
  const previewRef = useRef(value);

  const widthRef = useRef(0);
  const host = useRef({ value, onSlidingComplete });
  useLayoutEffect(() => {
    host.current = { value, onSlidingComplete };
  });

  const handleLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  // oxlint-disable-next-line react/refs -- the handlers read the refs during a gesture, never during render
  const [responder] = useState(() => {
    // Where the reader was when the drag began: the place moves by how far the finger does, never to where it came down.
    let from = 0;
    const show = (f: number) => {
      previewRef.current = f;
      setPreview(f);
    };
    return PanResponder.create({
      // A touch alone moves nothing, so a brush against the bar does not lose the reader's place: only a drag along it does.
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > 4 && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => {
        from = host.current.value;
        setDragging(true);
        show(from);
      },
      onPanResponderMove: (_, { dx }) =>
        show(Math.max(0, Math.min(1, from + dx / (widthRef.current || 1)))),
      onPanResponderRelease: () => {
        setDragging(false);
        host.current.onSlidingComplete(previewRef.current);
      },
      onPanResponderTerminate: () => setDragging(false),
    });
  });

  const fraction = dragging ? preview : value;
  const filled = Math.max(0, Math.min(1, fraction));

  return (
    <View
      onLayout={handleLayout}
      style={{ paddingVertical: 8 }}
      // 44 tall to the finger: the bar and its padding are 20.
      hitSlop={{ top: 12, bottom: 12 }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Reading progress"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(filled * 100) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        // Screen-reader swipes step the progress by five percent.
        const step = e.nativeEvent.actionName === "increment" ? 0.05 : -0.05;
        onSlidingComplete(Math.max(0, Math.min(1, filled + step)));
      }}
      {...responder.panHandlers}
    >
      <View
        pointerEvents="none"
        style={{
          height: 4,
          borderRadius: 2,
          backgroundColor: colors.bgSunken,
          overflow: "visible",
        }}
      >
        <View
          pointerEvents="none"
          style={{
            height: "100%",
            width: `${filled * 100}%`,
            borderRadius: 2,
            backgroundColor: colors.brandUi,
          }}
        />
        {/* Thumb. Slightly taller and wider than the track; only shown
            while dragging to keep the resting state minimal. */}
        {dragging ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: -6,
              left: width * filled - 8,
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: colors.brandUi,
            }}
          />
        ) : null}
      </View>
      {dragging ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -22,
            left: Math.max(0, Math.min(width - 40, width * filled - 20)),
            backgroundColor: colors.bgBase,
            borderRadius: Radius,
            paddingHorizontal: 6,
            paddingVertical: 2,
          }}
        >
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 12,
              color: colors.textPrimary,
            }}
          >
            {Math.round(filled * 100)}%
          </Text>
        </View>
      ) : null}
    </View>
  );
}
