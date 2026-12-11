import { Platform, RefreshControl, type RefreshControlProps } from "react-native";

/** Hides the system spinner on iOS; pair with `RefreshMascot`. */
export function MatesRefreshControl(props: RefreshControlProps) {
  if (Platform.OS !== "ios") return <RefreshControl {...props} />;
  return (
    <RefreshControl
      {...props}
      tintColor="transparent"
      title=""
      titleColor="transparent"
      progressBackgroundColor="transparent"
    />
  );
}