import { useLayoutEffect, useRef, useState } from "react";
import {
  View,
  Text,
  PanResponder,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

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
  const completeRef = useRef(onSlidingComplete);
  useLayoutEffect(() => {
    completeRef.current = onSlidingComplete;
  });

  const handleLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  // oxlint-disable-next-line react/refs -- the handlers read the refs during a gesture, never during render
  const [responder] = useState(() => {
    const slide = (e: GestureResponderEvent) => {
      const f = Math.max(0, Math.min(1, e.nativeEvent.locationX / (widthRef.current || 1)));
      previewRef.current = f;
      setPreview(f);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        setDragging(true);
        slide(e);
      },
      onPanResponderMove: slide,
      onPanResponderRelease: () => {
        setDragging(false);
        completeRef.current(previewRef.current);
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
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Reading progress"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(filled * 100) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        // Screen-reader swipes step the progress by five percent.
        const step = e.nativeEvent.actionName === "increment" ? 0.05 : -0.05;
        completeRef.current(Math.max(0, Math.min(1, filled + step)));
      }}
      {...responder.panHandlers}
    >
      <View
        pointerEvents="none"
        style={{
          height: 4,
          borderRadius: 2,
          backgroundColor: colors.borderSubtle,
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
            backgroundColor: colors.bgElevated,
            borderColor: colors.borderSubtle,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 6,
            paddingVertical: 2,
          }}
        >
          <Text
            style={{
              fontFamily: Fonts.mono,
              fontSize: 10,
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
