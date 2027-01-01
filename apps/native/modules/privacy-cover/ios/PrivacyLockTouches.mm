#import "PrivacyLockTouches.h"

#import <React/RCTSurfaceTouchHandler.h>

@implementation PrivacyLockTouches

+ (void)attachToView:(UIView *)view
{
  [[RCTSurfaceTouchHandler new] attachToView:view];
}

@end
