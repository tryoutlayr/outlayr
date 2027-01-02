#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// Sends touches to React Native from a view that is not inside its root view.
@interface PrivacyLockTouches : NSObject

+ (void)attachToView:(UIView *)view;

@end

NS_ASSUME_NONNULL_END
