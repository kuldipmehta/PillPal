import { provideHttpClient } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  alarmOutline,
  calendarOutline,
  checkmarkCircleOutline,
  cloudUploadOutline,
  documentTextOutline,
  downloadOutline,
  eyeOffOutline,
  eyeOutline,
  lockClosedOutline,
  logoApple,
  logOutOutline,
  medkitOutline,
  notificationsOutline,
  peopleOutline,
  personAddOutline,
  printOutline,
  refreshOutline,
  shieldCheckmarkOutline,
  timeOutline,
  trashOutline,
  volumeHighOutline,
  warningOutline,
} from 'ionicons/icons';
import { AppComponent } from './app/app.component';

addIcons({
  alarmOutline,
  calendarOutline,
  checkmarkCircleOutline,
  cloudUploadOutline,
  documentTextOutline,
  downloadOutline,
  eyeOffOutline,
  eyeOutline,
  lockClosedOutline,
  logoApple,
  logOutOutline,
  medkitOutline,
  notificationsOutline,
  peopleOutline,
  personAddOutline,
  printOutline,
  refreshOutline,
  shieldCheckmarkOutline,
  timeOutline,
  trashOutline,
  volumeHighOutline,
  warningOutline,
});

bootstrapApplication(AppComponent, {
  providers: [provideIonicAngular({ mode: 'ios' }), provideHttpClient()],
}).catch((err) => console.error(err));
