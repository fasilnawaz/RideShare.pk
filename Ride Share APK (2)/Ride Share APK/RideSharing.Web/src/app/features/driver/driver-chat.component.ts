import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChatPageComponent } from '../chat/chat-page.component';

@Component({
  selector: 'app-driver-chat',
  standalone: true,
  imports: [CommonModule, ChatPageComponent],
  template: `
    <div class="driver-chat-container">
      <app-chat-page></app-chat-page>
    </div>
  `,
  styles: [`
    .driver-chat-container {
      width: 100%;
      padding-top: 12px;
      box-sizing: border-box;
    }
  `]
})
export class DriverChatComponent {}
